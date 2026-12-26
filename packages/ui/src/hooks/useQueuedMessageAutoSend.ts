import React from 'react';
import { queuedAgentMentions } from '@/stores/messageQueueMentions';
import { useShallow } from 'zustand/react/shallow';
import { getMessageQueueKey, parseMessageQueueKey, useMessageQueueStore, type MessageQueueTarget, type QueuedMessage } from '@/stores/messageQueueStore';
import { claimQueuedDelivery, registerQueuedDeliveries } from '@/stores/messageQueuePanels';
import { isDefiniteTransportFailure } from '@/lib/relay/transport-error';
import { getErrorStatus } from '@/sync/send-failure-classification';
import type { MessageIds, SlashRoute } from '@/sync/send-message-options';
import { resolveSlashRoute } from '@/sync/slash-route';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useSelectionStore } from '@/sync/selection-store';
import { useConfigStore } from '@/stores/useConfigStore';
import { useContextStore } from '@/stores/contextStore';
import { queuedContextToParts } from '@/components/chat/composer/submit/buildOutgoingMessage';
import { getDirectoryState } from '@/sync/sync-refs';
import { useDirectorySync } from '@/sync/sync-context';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { queuedHistorySubmission } from '@/stores/useInputHistoryStore';
import { buildSkillMentionInstruction } from '@/lib/skillMentionInstruction';
import * as sessionActions from '@/sync/session-actions';
import { isCompactionAdmitted } from '@/lib/opencode/queued-compaction';

type SessionStatusType = 'idle' | 'busy' | 'retry';

const RECENT_ABORT_WINDOW_MS = 2000;

const AUTO_SEND_RETRY_BASE_DELAY_MS = 2000;
const AUTO_SEND_RETRY_MAX_DELAY_MS = 60000;

export type QueuedAutoSendFailure = {
  messageId: string;
  failures: number;
  nextAttemptAt: number;
};

export const getQueuedAutoSendRetryDelayMs = (failures: number): number =>
  Math.min(AUTO_SEND_RETRY_BASE_DELAY_MS * 2 ** Math.max(failures - 1, 0), AUTO_SEND_RETRY_MAX_DELAY_MS);

export const isQueuedAutoSendBackedOff = (
  failure: QueuedAutoSendFailure | undefined,
  messageId: string,
  now: number,
): boolean => failure !== undefined && failure.messageId === messageId && now < failure.nextAttemptAt;

export const createQueuedAutoSendRetryScheduler = (
  onWake: () => void,
  now: () => number = Date.now,
  scheduleTimeout: (callback: () => void, delay: number) => ReturnType<typeof setTimeout> = setTimeout,
  cancelTimeout: (timer: ReturnType<typeof setTimeout>) => void = clearTimeout,
) => {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let scheduledAt: number | null = null;

  return {
    schedule(retryAt: number) {
      if (scheduledAt !== null && scheduledAt <= retryAt) return;
      if (timer !== null) cancelTimeout(timer);
      scheduledAt = retryAt;
      timer = scheduleTimeout(() => {
        timer = null;
        scheduledAt = null;
        onWake();
      }, Math.max(0, retryAt - now()));
    },
    dispose() {
      if (timer !== null) cancelTimeout(timer);
      timer = null;
      scheduledAt = null;
    },
  };
};

const getAbortHoldUntil = (sessionId: string): number | null => {
  const abortRecord = useSessionUIStore.getState().sessionAbortFlags.get(sessionId);
  if (!abortRecord) {
    return null;
  }
  const holdUntil = abortRecord.timestamp + RECENT_ABORT_WINDOW_MS;
  return Date.now() < holdUntil ? holdUntil : null;
};

export const buildQueuedAutoSendPayload = (queue: QueuedMessage[]) => {
  const queued = queue[0];
  if (!queued) {
    return null;
  }

  return {
    queuedMessageId: queued.id,
    historySubmissions: [queuedHistorySubmission(queued.content, queued.attachments ?? [], queued.context)],
    primaryText: queued.text,
    primaryAttachments: queued.attachments ?? [],
    agentMentions: queuedAgentMentions(queued),
    skillNames: queued.skills ?? [],
    additionalParts: queuedContextToParts(queued.context ?? []),
    sendConfig: queued.sendConfig,
    goal: queued.goal ?? null,
    action: queued.action,
    actionId: queued.actionId,
    actionSelection: queued.actionSelection,
  };
};

type QueuedAutoSendPayload = NonNullable<ReturnType<typeof buildQueuedAutoSendPayload>>;

export const runQueuedAutoSendAction = (
  target: MessageQueueTarget,
  payload: QueuedAutoSendPayload,
  requestLeaving: () => Promise<void>,
  compact: typeof sessionActions.compactSession = sessionActions.compactSession,
) => {
  if (payload.action !== 'compact') return null;
  if (target.runtimeKey !== getRuntimeKey()) throw new Error('Queued compaction belongs to another runtime');
  if (payload.actionSelection === 'captured' && !(payload.sendConfig?.providerID && payload.sendConfig.modelID)) {
    throw new Error('Queued compaction lost its captured model selection');
  }
  const selection = payload.sendConfig?.providerID && payload.sendConfig.modelID ? {
    providerID: payload.sendConfig.providerID,
    modelID: payload.sendConfig.modelID,
    variant: payload.sendConfig.variant,
  } : null;
  if (!payload.actionId) throw new Error('Queued compaction has no stable inbox id');
  return compact(target.sessionId, selection, target.directory, {
    id: payload.actionId, mode: 'queue', selection: payload.actionSelection, requestLeaving,
  });
};

const heldCompactionWasAdmitted = async (target: MessageQueueTarget, { action, actionId }: QueuedAutoSendPayload): Promise<boolean> => {
  if (action !== 'compact' || !actionId || target.runtimeKey !== getRuntimeKey()) return false;
  return isCompactionAdmitted(target.sessionId, actionId, target.directory).catch((error) => {
    console.warn('[queue] could not check a queued compaction:', error);
    return false;
  });
};

type ResolvedQueuedSendConfig = {
  providerID: string;
  modelID: string;
  agent?: string;
  variant?: string;
  keepSessionModel?: boolean;
  keepSessionAgent?: boolean;
};

export const sendQueuedAutoSendPayload = (
  target: MessageQueueTarget,
  payload: QueuedAutoSendPayload,
  resolved: ResolvedQueuedSendConfig,
  claimed?: { ids: MessageIds; route: SlashRoute; requestLeaving: () => Promise<void> },
) => {
  return useSessionUIStore.getState().sendMessage(
    payload.primaryText,
    resolved.providerID,
    resolved.modelID,
    resolved.agent,
    payload.primaryAttachments,
    payload.agentMentions,
    payload.additionalParts.length > 0 ? payload.additionalParts : undefined,
    resolved.variant,
    'normal',
    {
      target,
      historySubmissions: payload.historySubmissions,
      queuedGoal: payload.goal,
      ...(claimed && { messageIds: claimed.ids, slashRoute: claimed.route, progress: { requestLeaving: claimed.requestLeaving } }),
      ...(resolved.keepSessionModel && { keepSessionModel: true }),
      ...(resolved.keepSessionAgent && { keepSessionAgent: true }),
      ...(payload.skillNames.length > 0 && { skills: { names: payload.skillNames, instructionFor: buildSkillMentionInstruction } }),
    },
  );
};

const resolveSessionSendConfig = (sessionId: string) => {
  const context = useContextStore.getState();
  const config = useConfigStore.getState();
  const selection = useSelectionStore.getState();

  const selectedAgent =
    context.getSessionAgentSelection(sessionId)
    ?? context.getCurrentAgent(sessionId)
    ?? config.currentAgentName
    ?? undefined;

  const sessionModel = context.getSessionModelSelection(sessionId);
  const agentModel = selectedAgent
    ? context.getAgentModelForSession(sessionId, selectedAgent)
    : null;

  const providerID =
    agentModel?.providerId
    ?? sessionModel?.providerId
    ?? config.currentProviderId
    ?? selection.lastUsedProvider?.providerID;
  const modelID =
    agentModel?.modelId
    ?? sessionModel?.modelId
    ?? config.currentModelId
    ?? selection.lastUsedProvider?.modelID;

  const savedVariant =
    selectedAgent && providerID && modelID
      ? (() => {
        const live = selection.getAgentModelVariantForSession(sessionId, selectedAgent, providerID, modelID);
        return live !== undefined
          ? live
          : context.getAgentModelVariantForSession(sessionId, selectedAgent, providerID, modelID);
      })()
      : undefined;
  const variant = savedVariant ?? undefined;

  return {
    providerID,
    modelID,
    agent: selectedAgent,
    variant,
  };
};

export const shouldDispatchQueuedAutoSend = (
  previousStatusType: SessionStatusType | undefined,
  currentStatusType: SessionStatusType,
  hasQueuedItems: boolean = false,
): boolean => {
  if (hasQueuedItems && currentStatusType === 'idle') return true;
  return (previousStatusType === 'busy' || previousStatusType === 'retry')
    && currentStatusType === 'idle';
};

export const resolveQueuedSessionStatusType = (
  sessionId: string,
  directory: string,
): SessionStatusType => {
  const state = getDirectoryState(directory);
  const statusType = state?.session_status?.[sessionId]?.type;
  if (statusType === 'busy' || statusType === 'retry') {
    return statusType;
  }
  const sessionMessages = state?.message?.[sessionId];
  const lastMessage = sessionMessages && sessionMessages.length > 0
    ? sessionMessages[sessionMessages.length - 1]
    : undefined;
  if (
    lastMessage?.role === 'assistant'
    && typeof (lastMessage as { time?: { completed?: number } }).time?.completed !== 'number'
  ) {
    return 'busy';
  }
  return 'idle';
};

export function useQueuedMessageAutoSend(enabledOrOptions?: boolean | { enabled?: boolean }) {
  const enabled = typeof enabledOrOptions === 'boolean' ? enabledOrOptions : (enabledOrOptions?.enabled ?? true);
  const queuedMessages = useMessageQueueStore((state) => state.queuedMessages);
  const sessionStatusRecord = useDirectorySync((state) => state.session_status);
  const currentDirectory = useDirectoryStore((state) => state.currentDirectory);
  const archivedSessions = useGlobalSessionsStore((state) => state.archivedSessions);
  const archivedSessionIds = React.useMemo(() => new Set(archivedSessions.map((session) => session.id)), [archivedSessions]);
  const queuedSessionIds = React.useMemo(() => {
    const ids = new Set<string>();
    for (const key of Object.keys(queuedMessages)) {
      const target = parseMessageQueueKey(key);
      if (target && target.runtimeKey === getRuntimeKey() && target.directory === currentDirectory && !archivedSessionIds.has(target.sessionId)) ids.add(target.sessionId);
    }
    return [...ids].sort();
  }, [archivedSessionIds, currentDirectory, queuedMessages]);
  const trailingMessageSignature = useDirectorySync(useShallow((state) => queuedSessionIds.map((sessionId) => {
    const messages = state.message[sessionId];
    const last = messages?.[messages.length - 1];
    if (!last) return '';
    const completed = last.role !== 'assistant' || last.time.completed !== undefined;
    return `${last.id}:${completed}`;
  })));

  const inFlightSessionsRef = React.useRef<Set<string>>(new Set());
  const registeredIdsRef = React.useRef<Set<string>>(new Set());
  const sendFailuresRef = React.useRef<Map<string, QueuedAutoSendFailure>>(new Map());
  const previousStatusRef = React.useRef<Map<string, SessionStatusType>>(new Map());
  const [retryTick, setRetryTick] = React.useState(0);
  const retryScheduler = React.useMemo(
    () => createQueuedAutoSendRetryScheduler(() => setRetryTick((value) => value + 1)),
    [],
  );

  React.useEffect(() => () => retryScheduler.dispose(), [retryScheduler]);

  React.useEffect(() => {
    if (!enabled) {
      return;
    }

    const dispatchSessionQueue = async (target: MessageQueueTarget, queueSnapshot: QueuedMessage[]) => {
      const { sessionId } = target;
      const targetKey = getMessageQueueKey(target);
      const inFlightKey = `${target.runtimeKey}\n${sessionId}`;
      if (queueSnapshot.length === 0) {
        return;
      }
      if (inFlightSessionsRef.current.has(inFlightKey)) {
        return;
      }
      const abortHoldUntil = getAbortHoldUntil(sessionId);
      if (abortHoldUntil !== null) {
        retryScheduler.schedule(abortHoldUntil);
        return;
      }

      const currentStatus = resolveQueuedSessionStatusType(sessionId, target.directory);
      if (currentStatus !== 'idle') {
        return;
      }

      const sendable = useMessageQueueStore.getState().getSendableQueue(target);
      if (sendable.length === 0) {
        return;
      }
      const failure = sendFailuresRef.current.get(targetKey);
      if (failure && !sendable.some(({ id }) => id === failure.messageId)) sendFailuresRef.current.delete(targetKey);

      inFlightSessionsRef.current.add(inFlightKey);
      let sendingId: string | null = null;
      try {
        for (const queued of sendable) {
          const payload = buildQueuedAutoSendPayload([queued]);
          if (!payload) return;

          if (failure && isQueuedAutoSendBackedOff(failure, payload.queuedMessageId, Date.now())) {
            retryScheduler.schedule(failure.nextAttemptAt);
            return;
          }

          const captured = payload.sendConfig;
          const resolved = captured?.providerID && captured?.modelID
            ? captured
            : resolveSessionSendConfig(sessionId);
          if (payload.action !== 'compact' && (!resolved.providerID || !resolved.modelID)) {
            retryScheduler.schedule(Date.now() + AUTO_SEND_RETRY_BASE_DELAY_MS);
            return;
          }

          const claim = await claimQueuedDelivery(payload.queuedMessageId, {
            resolveRoute: () => resolveSlashRoute(payload.primaryText, target.directory),
            isIdle: () => resolveQueuedSessionStatusType(sessionId, target.directory) === 'idle',
          });
          const held = useMessageQueueStore.getState();
          const location = held.locateQueuedMessage(target, payload.queuedMessageId);
          if (claim.kind === 'delivered') {
            held.removeFromQueue(location, payload.queuedMessageId);
            continue;
          }
          if (claim.kind === 'held') {
            if (await heldCompactionWasAdmitted(target, payload)) held.removeFromQueue(held.locateQueuedMessage(target, payload.queuedMessageId), payload.queuedMessageId);
            continue;
          }
          if (claim.kind === 'attempting') {
            retryScheduler.schedule(Date.now() + AUTO_SEND_RETRY_BASE_DELAY_MS);
            return;
          }
          if (claim.kind === 'busy') return;
          if (!held.getQueueForTarget(location).some((message) => message.id === payload.queuedMessageId)) {
            await claim.settle('failed');
            continue;
          }

          sendingId = payload.queuedMessageId;
          held.markSending(target, payload.queuedMessageId);
          let requestLeft = false;
          const requestLeaving = async () => {
            await claim.dispatched();
            requestLeft = true;
          };
          try {
            if (payload.action === 'compact') {
              await runQueuedAutoSendAction(target, payload, requestLeaving);
            } else {
              if (!resolved.providerID || !resolved.modelID) throw new Error('Queued message has no model selection');
              await sendQueuedAutoSendPayload(target, payload, {
                providerID: resolved.providerID,
                modelID: resolved.modelID,
                agent: resolved.agent,
                variant: resolved.variant,
                keepSessionModel: resolved !== captured || captured?.keepSessionModel === true,
                keepSessionAgent: resolved !== captured || captured?.keepSessionAgent === true,
              }, {
                ...claim,
                requestLeaving,
              });
            }
          } catch (error) {
            const status = getErrorStatus(error);
            const refused = (error instanceof Error && isDefiniteTransportFailure(error))
              || (status !== null && status >= 400 && status < 500 && status !== 408 && status !== 409);
            const uncertain = requestLeft && !refused;
            await claim.settle(uncertain ? 'uncertain' : 'failed').catch(console.warn);
            console.warn('[queue] queued auto-send failed:', error);
            if (uncertain) {
              sendFailuresRef.current.delete(targetKey);
              retryScheduler.schedule(Date.now() + AUTO_SEND_RETRY_BASE_DELAY_MS);
              return;
            }
            const priorFailures = failure?.messageId === payload.queuedMessageId ? failure.failures : 0;
            const failures = priorFailures + 1;
            const nextAttemptAt = Date.now() + getQueuedAutoSendRetryDelayMs(failures);
            sendFailuresRef.current.set(targetKey, {
              messageId: payload.queuedMessageId,
              failures,
              nextAttemptAt,
            });
            retryScheduler.schedule(nextAttemptAt);
            return;
          }
          await claim.settle('delivered').catch(console.warn);
          const queue = useMessageQueueStore.getState();
          queue.removeFromQueue(queue.locateQueuedMessage(target, payload.queuedMessageId), payload.queuedMessageId);
          sendFailuresRef.current.delete(targetKey);
          return;
        }
      } catch (error) {
        console.warn('[queue] queued auto-send could not claim a message:', error);
        retryScheduler.schedule(Date.now() + AUTO_SEND_RETRY_BASE_DELAY_MS);
      } finally {
        inFlightSessionsRef.current.delete(inFlightKey);
        if (sendingId) {
          const queue = useMessageQueueStore.getState();
          queue.clearSending(queue.locateQueuedMessage(target, sendingId), sendingId);
        }
      }
    };

    const unregistered = Object.values(queuedMessages).flat().map(({ id }) => id).filter((id) => !registeredIdsRef.current.has(id));
    if (unregistered.length > 0) {
      for (const id of unregistered) registeredIdsRef.current.add(id);
      void registerQueuedDeliveries(unregistered).catch(() => {
        for (const id of unregistered) registeredIdsRef.current.delete(id);
      });
    }

    const statusRecord = sessionStatusRecord ?? {};
    const nextStatusMap = new Map(previousStatusRef.current);
    for (const [sessionId, status] of Object.entries(statusRecord)) {
      if (status) {
        nextStatusMap.set(sessionId, status.type as SessionStatusType);
      }
    }

    const queueEntries = Object.entries(queuedMessages);
    queueEntries.forEach(([key, queue]) => {
      const target = parseMessageQueueKey(key);
      if (!target || target.runtimeKey !== getRuntimeKey() || target.directory !== currentDirectory) return;
      const { sessionId } = target;
      const currentStatusType = resolveQueuedSessionStatusType(sessionId, target.directory);
      const previousStatusType = previousStatusRef.current.get(sessionId);
      if (queue.length > 0 && shouldDispatchQueuedAutoSend(previousStatusType, currentStatusType, queue.length > 0)) {
        void dispatchSessionQueue(target, queue);
      }

      nextStatusMap.set(sessionId, currentStatusType);
    });

    previousStatusRef.current = nextStatusMap;
  }, [enabled, queuedMessages, sessionStatusRecord, trailingMessageSignature, currentDirectory, retryTick, retryScheduler]);
}

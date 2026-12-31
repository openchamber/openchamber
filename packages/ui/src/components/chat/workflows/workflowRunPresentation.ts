import React from 'react';

import type { IconName } from '@/components/icon/icons';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import type { I18nKey } from '@/lib/i18n/messages/en';
import type { Message } from '@/lib/opencode/model';
import { findSessionModelKey } from '@/lib/routing/contextWindowLimits';
import { sendWorkflowRunAction, type WorkflowRunAction } from '@/lib/workflows/api';
import type { WorkflowAgent, WorkflowAgentState, WorkflowRun, WorkflowRunState } from '@/lib/workflows/model';
import { normalizePath } from '@/lib/pathNormalization';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { type ChildStoreManager } from '@/sync/child-store';
import { subscribeDirectorySessionMessages } from '@/sync/session-message-subscribers';
import { useGlobalBlockingRequestsStore } from '@/sync/global-blocking-requests';
import { useChildStoreManager } from '@/sync/sync-context';

type StateLook = { icon: IconName; color?: string; labelKey: I18nKey };

const WORKFLOW_RUN_STATE_LOOK = {
  'awaiting-approval': { icon: 'time', color: 'var(--status-warning)', labelKey: 'chat.workflow.state.awaitingApproval' },
  running: { icon: 'record-circle', color: 'var(--status-info)', labelKey: 'chat.workflow.state.running' },
  waiting: { icon: 'question', color: 'var(--status-warning)', labelKey: 'chat.workflow.state.waiting' },
  completed: { icon: 'checkbox-circle', color: 'var(--status-success)', labelKey: 'chat.workflow.state.completed' },
  failed: { icon: 'close-circle', color: 'var(--status-error)', labelKey: 'chat.workflow.state.failed' },
  stopped: { icon: 'stop', labelKey: 'chat.workflow.state.stopped' },
  declined: { icon: 'close-circle', labelKey: 'chat.workflow.state.declined' },
} satisfies Record<WorkflowRunState, StateLook>;

const WORKFLOW_AGENT_STATE_LOOK = {
  queued: { icon: 'time', labelKey: 'chat.workflow.agent.queued' },
  running: { icon: 'record-circle', color: 'var(--status-info)', labelKey: 'chat.workflow.agent.running' },
  completed: { icon: 'checkbox-circle', color: 'var(--status-success)', labelKey: 'chat.workflow.agent.completed' },
  failed: { icon: 'close-circle', color: 'var(--status-error)', labelKey: 'chat.workflow.agent.failed' },
  stopped: { icon: 'stop', labelKey: 'chat.workflow.agent.stopped' },
} satisfies Record<WorkflowAgentState, StateLook>;

export const workflowRunLook = (state: WorkflowRunState): StateLook => WORKFLOW_RUN_STATE_LOOK[state];

export const resumeTooltipKey = (run: WorkflowRun): I18nKey => (
  run.state === 'completed' ? 'contextTooltips.workspace.workflow.resumeFailed' : 'contextTooltips.workspace.workflow.resume'
);

export const shortModel = (model: string): string => model.slice(model.indexOf('/') + 1);

type WorkflowAgentWait = 'permission' | 'question' | null;

const WORKFLOW_AGENT_WAIT_LOOK = {
  permission: { icon: 'alert', color: 'var(--status-warning)', labelKey: 'chat.workStatus.subagent.needsPermission' },
  question: { icon: 'alert', color: 'var(--status-warning)', labelKey: 'chat.workStatus.subagent.askedQuestion' },
} satisfies Record<NonNullable<WorkflowAgentWait>, StateLook>;

export const workflowAgentLook = (state: WorkflowAgentState, wait: WorkflowAgentWait = null): StateLook => (
  wait ? WORKFLOW_AGENT_WAIT_LOOK[wait] : WORKFLOW_AGENT_STATE_LOOK[state]
);

export const useWorkflowAgentWait = (sessionId: string | undefined): WorkflowAgentWait => useGlobalBlockingRequestsStore((state) => {
  const pending = sessionId ? state.bySession.get(sessionId) : undefined;
  if (pending?.permissions.length) return 'permission';
  return pending?.forms.length ? 'question' : null;
});

const replyModels = new WeakMap<readonly Message[], string | null>();

const latestReplyModel = (messages: readonly Message[] | undefined): string | null => {
  if (!messages) return null;
  const cached = replyModels.get(messages);
  if (cached !== undefined) return cached;

  let model: string | null = null;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role !== 'assistant') continue;
    const { providerID, modelID } = message;
    if (!providerID || !modelID) continue;
    model = `${providerID}/${modelID}`;
    break;
  }
  replyModels.set(messages, model);
  return model;
};

const subscribeAgentMessages = (childStores: ChildStoreManager, directory: string, sessionId: string, notify: () => void): (() => void) => {
  let store = childStores.children.get(directory);
  const subscribe = () => store && subscribeDirectorySessionMessages(store, sessionId, (change) => {
    if (change.messagesChanged) notify();
  });
  let stopMessages = subscribe();
  let active = true;
  const stopRegistry = childStores.subscribeRegistry(() => {
    const next = childStores.children.get(directory);
    if (store === next) return;
    stopMessages?.();
    store = next;
    stopMessages = subscribe();
    queueMicrotask(() => { if (active) notify(); });
  });
  return () => {
    active = false;
    stopRegistry();
    stopMessages?.();
  };
};

export const useWorkflowAgentModel = (agent: WorkflowAgent, runDirectory: string): string | null => {
  const sessionId = agent.model ? undefined : agent.sessionId;
  const directory = normalizePath(agent.directory ?? runDirectory);
  const childStores = useChildStoreManager();
  const onRecord = useGlobalSessionsStore((state) => (sessionId ? findSessionModelKey(state.entityById.get(sessionId)) : null));
  const answering = React.useSyncExternalStore(
    React.useCallback(
      (notify: () => void) => (sessionId && directory ? subscribeAgentMessages(childStores, directory, sessionId, notify) : () => undefined),
      [childStores, directory, sessionId],
    ),
    () => (sessionId && directory ? latestReplyModel(childStores.children.get(directory)?.getState().message[sessionId]) : null),
    () => null,
  );
  return agent.model ?? answering ?? onRecord;
};

type WorkflowRunActions = {
  pendingOf: (runId: string) => WorkflowRunAction | null;
  act: (run: WorkflowRun, action: WorkflowRunAction) => void;
};

export const useWorkflowRunAction = (): WorkflowRunActions => {
  const { t } = useI18n();
  const [pending, setPending] = React.useState<ReadonlyMap<string, WorkflowRunAction>>(() => new Map());
  const inFlight = React.useRef(new Set<string>());
  const act = React.useCallback((run: WorkflowRun, action: WorkflowRunAction) => {
    if (inFlight.current.has(run.id)) return;
    inFlight.current.add(run.id);
    setPending((current) => new Map(current).set(run.id, action));
    void sendWorkflowRunAction(run, action)
      .catch((error: Error) => {
        toast.error(t('chat.workflow.actionFailed'), { description: error.message });
      })
      .finally(() => {
        inFlight.current.delete(run.id);
        setPending((current) => {
          const next = new Map(current);
          next.delete(run.id);
          return next;
        });
      });
  }, [t]);
  return { pendingOf: (runId) => pending.get(runId) ?? null, act };
};

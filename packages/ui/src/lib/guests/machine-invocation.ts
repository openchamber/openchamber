import { GUEST_GENERATE_TIMEOUT_MS, GUEST_REQUEST_TIMEOUT_MS, OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL, type GuestMessage, type HostMessage } from '@openchamber/sdk';
import { create } from 'zustand';

import { useNodesStore } from '@/lib/locations/nodes-store';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { machinePluginMode } from '@/lib/surfaces/modes';
import { generateUuid } from '@/lib/uuid';
import { afterDelay } from '@/lib/timing/afterDelay';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { machineOfScope, useGuestScopeStore } from './folders';
import { machineGuestOfMode } from './machine-store';
import { machineSessionOf } from './machine-workspace';
import { isGuestActive } from './capabilities';
import { chatGuestScopeIsCurrent, type ChatGuestScope } from './machine-scope-context';

type Request = Extract<HostMessage, { type: 'resolve' | 'action' }>;
type Reply = Extract<GuestMessage, { type: 'resolve-result' | 'action-result' }>;
export type MachineInvocation = {
  nodeId: string;
  guestId: string;
  entry: string;
  sessionId: string | null;
  directory: string;
  request: Request;
  current: () => boolean;
  beginConsent: () => void;
  wasDelivered: () => boolean;
  take: () => Request | null;
  takeStart: () => boolean;
  waitForMachine: () => () => void;
  finish: (reply: Reply | null) => void;
};

export const useMachineInvocations = create<{ requests: MachineInvocation[] }>(() => ({ requests: [] }));

export const machineDraftOf = (nodeId: string) => {
  const { currentSessionId, newSessionDraft: draft } = useSessionUIStore.getState();
  const directory = draft.bootstrapPendingDirectory ?? draft.directoryOverride;
  if (currentSessionId || !draft.open || !draft.workDraftId || !directory || nodeIdOfLocation(directory) !== nodeId) return null;
  return { directory, workDraftId: draft.workDraftId };
};

export const invokeMachineGuest = (
  nodeId: string,
  guestId: string,
  input: Pick<Extract<Request, {type: 'resolve'}>, 'type' | 'payload'> | Pick<Extract<Request, {type: 'action'}>, 'type' | 'payload'>,
  chatScope?: ChatGuestScope | null,
): Promise<Reply | null> => {
  const mode = machinePluginMode(nodeId, guestId);
  const guest = machineGuestOfMode(mode);
  const entry = guest?.backgroundEntry ?? guest?.entry;
  if (chatScope && !chatGuestScopeIsCurrent(chatScope)) return Promise.resolve(null);
  const sessionId = chatScope ? chatScope.sessionId : useSessionUIStore.getState().currentSessionId;
  if (input.type === 'action' && 'sessionId' in input.payload && input.payload.sessionId !== sessionId) return Promise.resolve(null);
  let directory: string | null | undefined;
  let sameChat: () => boolean;
  if (chatScope) {
    if (chatScope.nodeId !== nodeId || nodeIdOfLocation(chatScope.directory) !== nodeId) return Promise.resolve(null);
    if (chatScope.sessionId) {
      directory = chatScope.directory;
      if (!directory || machineSessionOf(nodeId, sessionId)?.directory !== directory) return Promise.resolve(null);
      sameChat = () => Boolean(chatGuestScopeIsCurrent(chatScope)
        && machineSessionOf(nodeId, sessionId)?.directory === directory);
    } else {
      const draftId = chatScope.workDraftId ?? null;
      directory = chatScope.directory;
      const draft = machineDraftOf(nodeId);
      if (!directory || !draftId || draft?.directory !== directory || draft.workDraftId !== draftId) return Promise.resolve(null);
      sameChat = () => {
        const currentDraft = machineDraftOf(nodeId);
        return Boolean(chatGuestScopeIsCurrent(chatScope)
          && currentDraft?.directory === directory && currentDraft?.workDraftId === draftId);
      };
    }
  } else {
    const draft = machineDraftOf(nodeId);
    directory = draft?.directory ?? machineSessionOf(nodeId, sessionId)?.directory;
    if (!directory) return Promise.resolve(null);
    sameChat = () => {
      if (sessionId) return sessionId === useSessionUIStore.getState().currentSessionId && machineSessionOf(nodeId, sessionId)?.directory === directory;
      const now = machineDraftOf(nodeId);
      return now?.directory === directory && now?.workDraftId === draft?.workDraftId;
    };
  }
  const runtime = getRuntimeKey();
  const current = () => {
    const scopeOk = chatScope
      ? chatGuestScopeIsCurrent(chatScope) && nodeIdOfLocation(chatScope.directory) === nodeId
      : machineOfScope(useGuestScopeStore.getState().paths) === nodeId;
    return Boolean(guest && machineGuestOfMode(mode) === guest && isGuestActive(guest) && runtime === getRuntimeKey()
      && scopeOk && useNodesStore.getState().nodes.get(nodeId)?.reach === 'online' && sameChat());
  };
  if (!entry || !current() || useMachineInvocations.getState().requests.length >= 8) return Promise.resolve(null);
  const id = generateUuid();
  const request = { ...input, channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, id } satisfies Request;
  const pressed = navigator.userActivation?.isActive === true;
  return new Promise((resolve) => {
    let active = true;
    let delivered = false;
    let started = false;
    const finish = (reply: Reply | null) => {
      if (!active) return;
      active = false;
      cancelTimeout();
      useMachineInvocations.setState((state) => ({ requests: state.requests.filter((item) => item.request.id !== id) }));
      resolve(current() ? reply : null);
    };
    let cancelTimeout = afterDelay(GUEST_REQUEST_TIMEOUT_MS, () => finish(null));
    let deliveredAt = 0;
    let pending = 0;
    const arm = (ms: number) => {
      cancelTimeout();
      cancelTimeout = afterDelay(ms, () => finish(null));
    };
    const invocation: MachineInvocation = {
      nodeId, guestId, entry, sessionId, directory, request, current: () => active && current(), finish,
      beginConsent: () => { if (!delivered) cancelTimeout(); },
      wasDelivered: () => delivered && active,
      take: () => {
        if (!active || delivered || !current()) return null;
        delivered = true;
        deliveredAt = performance.now();
        arm(GUEST_REQUEST_TIMEOUT_MS);
        return request;
      },
      waitForMachine: () => {
        if (++pending === 1) arm(GUEST_GENERATE_TIMEOUT_MS + GUEST_REQUEST_TIMEOUT_MS - (performance.now() - deliveredAt));
        return () => {
          if (--pending === 0 && active) arm(GUEST_REQUEST_TIMEOUT_MS);
        };
      },
      takeStart: () => {
        if (!active || !delivered || started || !pressed || performance.now() - deliveredAt > 5_000 || !current()) return false;
        started = true;
        return true;
      },
    };
    useMachineInvocations.setState((state) => ({ requests: [...state.requests, invocation] }));
  });
};

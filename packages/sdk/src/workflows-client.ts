import { OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL } from './api-version.ts';
import type { HostResultPayload } from './contract.ts';
import { HostRequestError, requireIdentity } from './host-errors.ts';
import { GUEST_WORKFLOW_ID_MAX, type GuestWorkflowMessage, type GuestWorkflowRunsListOptions, type GuestWorkflowRunsSnapshot, type HostWorkflowRunsMessage } from './workflows.ts';

type Listener = (snapshot: GuestWorkflowRunsSnapshot) => void;

export type GuestWorkflowsClient = {
  listWorkflowRuns: (sessionId: string, options?: GuestWorkflowRunsListOptions) => Promise<GuestWorkflowRunsSnapshot>;
  onWorkflowRuns: (sessionId: string, listener: Listener) => Promise<() => void>;
  openWorkflowRun: (sessionId: string, runId: string) => Promise<void>;
};

type WorkflowsTransport = {
  send: (message: GuestWorkflowMessage) => Promise<HostResultPayload | undefined>;
  post: (message: GuestWorkflowMessage) => void;
  nextId: () => string;
  isDisposed: () => boolean;
  emit: (listeners: Iterable<Listener>, snapshot: GuestWorkflowRunsSnapshot) => void;
};

const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION } as const;

const snapshotFor = (value: HostResultPayload | undefined, sessionId: string): value is GuestWorkflowRunsSnapshot => (
  Boolean(value && 'kind' in value && value.kind === 'workflow-runs' && value.sessionId === sessionId
    && Array.isArray(value.runs) && Number.isSafeInteger(value.runsTotal) && value.runsTotal >= 0
    && (value.complete === true || value.complete === false) && ['loading', 'ready', 'error', 'unavailable'].includes(value.state))
);

export const guestWorkflowsCalls = ({ send, post, nextId, isDisposed, emit }: WorkflowsTransport) => {
  const listeners = new Map<string, { sessionId: string; listener: Listener }>();
  const postUnsubscribe = (subscriptionId: string) => post({
    ...envelope, type: 'workflow-runs-unsubscribe', id: nextId(), payload: { subscriptionId },
  });
  const calls: GuestWorkflowsClient = {
    listWorkflowRuns: async (sessionId, options) => {
      requireIdentity(sessionId, GUEST_WORKFLOW_ID_MAX);
      const { runsOffset } = options ?? {};
      if (runsOffset !== undefined && (!Number.isSafeInteger(runsOffset) || runsOffset < 0)) {
        throw new HostRequestError('HOST_REJECTED', 'Workflow run offset must be a non-negative safe integer.');
      }
      const result = await send({ ...envelope, type: 'workflow-runs-list', id: nextId(), payload: { sessionId, runsOffset } });
      if (!snapshotFor(result, sessionId)) {
        throw new HostRequestError('HOST_REJECTED', 'Host did not return workflow runs for that session.');
      }
      return result;
    },
    onWorkflowRuns: async (sessionId, listener) => {
      requireIdentity(sessionId, GUEST_WORKFLOW_ID_MAX);
      const subscriptionId = nextId();
      const unsubscribe = () => {
        if (listeners.delete(subscriptionId) && !isDisposed()) postUnsubscribe(subscriptionId);
      };
      listeners.set(subscriptionId, { sessionId, listener });
      try {
        await send({ ...envelope, type: 'workflow-runs-subscribe', id: nextId(), payload: { subscriptionId, sessionId } });
      } catch (error) {
        unsubscribe();
        throw error;
      }
      return unsubscribe;
    },
    openWorkflowRun: async (sessionId, runId) => {
      requireIdentity(sessionId, GUEST_WORKFLOW_ID_MAX);
      requireIdentity(runId, GUEST_WORKFLOW_ID_MAX);
      await send({ ...envelope, type: 'workflow-run-open', id: nextId(), payload: { sessionId, runId } });
    },
  };
  return {
    calls,
    push: ({ payload }: HostWorkflowRunsMessage) => {
      const entry = listeners.get(payload.subscriptionId);
      if (!entry || !snapshotFor(payload.snapshot, entry.sessionId)) return;
      if (payload.terminal === true) listeners.delete(payload.subscriptionId);
      emit([entry.listener], payload.snapshot);
    },
    dispose: () => {
      for (const subscriptionId of listeners.keys()) postUnsubscribe(subscriptionId);
      listeners.clear();
    },
  };
};

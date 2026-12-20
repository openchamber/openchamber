import { OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL } from './api-version.ts';
import type { HostResultPayload } from './contract.ts';
import { HostRequestError, requireIdentity } from './host-errors.ts';
import { GUEST_KNOWLEDGE_ID_MAX, type GuestKnowledgeListOptions, type GuestKnowledgeMessage, type GuestKnowledgePlanContent, type GuestKnowledgeSnapshot, type HostKnowledgeMessage } from './knowledge.ts';

export type GuestKnowledgeClient = {
  listKnowledge: (projectId: string, options?: GuestKnowledgeListOptions) => Promise<GuestKnowledgeSnapshot>;
  onKnowledge: (projectId: string, listener: (snapshot: GuestKnowledgeSnapshot) => void) => Promise<() => void>;
  readKnowledgePlan: (projectId: string, planId: string) => Promise<GuestKnowledgePlanContent>;
  openKnowledgePlan: (projectId: string, planId: string) => Promise<void>;
};

type Listener = (snapshot: GuestKnowledgeSnapshot) => void;
type KnowledgeTransport = {
  send: (message: GuestKnowledgeMessage) => Promise<HostResultPayload | undefined>;
  post: (message: GuestKnowledgeMessage) => void;
  nextId: () => string;
  isDisposed: () => boolean;
  emit: (listeners: Iterable<Listener>, snapshot: GuestKnowledgeSnapshot) => void;
};

const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION } as const;

const isCount = (value: number): boolean => Number.isSafeInteger(value) && value >= 0;

const validSnapshot = (snapshot: GuestKnowledgeSnapshot): boolean =>
  Array.isArray(snapshot.plans) && Array.isArray(snapshot.todos)
  && isCount(snapshot.plansTotal) && isCount(snapshot.todosTotal) && (snapshot.complete === true || snapshot.complete === false)
  && ['ready', 'loading', 'error'].includes(snapshot.state);

export const guestKnowledgeCalls = ({ send, post, nextId, isDisposed, emit }: KnowledgeTransport) => {
  const listeners = new Map<string, Listener>();
  const calls: GuestKnowledgeClient = {
    listKnowledge: async (projectId, options) => {
      requireIdentity(projectId, GUEST_KNOWLEDGE_ID_MAX);
      const { plansOffset, todosOffset } = options ?? {};
      if ([plansOffset, todosOffset].some((offset) => offset !== undefined && !isCount(offset))) {
        throw new HostRequestError('HOST_REJECTED', 'Knowledge offsets must be non-negative safe integers.');
      }
      const result = await send({ ...envelope, type: 'knowledge-list', id: nextId(), payload: { projectId, plansOffset, todosOffset } });
      if (!result || !('kind' in result) || result.kind !== 'knowledge' || result.projectId !== projectId
        || !validSnapshot(result)) {
        throw new HostRequestError('HOST_REJECTED', 'Host did not return project knowledge.');
      }
      return result;
    },
    onKnowledge: async (projectId, listener) => {
      requireIdentity(projectId, GUEST_KNOWLEDGE_ID_MAX);
      const subscriptionId = nextId();
      const unsubscribe = () => {
        if (!listeners.delete(subscriptionId) || isDisposed()) return;
        post({ ...envelope, type: 'knowledge-unsubscribe', id: nextId(), payload: { subscriptionId } });
      };
      listeners.set(subscriptionId, (snapshot) => {
        if (snapshot?.kind === 'knowledge' && snapshot.projectId === projectId && validSnapshot(snapshot)) listener(snapshot);
      });
      try {
        await send({ ...envelope, type: 'knowledge-subscribe', id: nextId(), payload: { subscriptionId, projectId } });
      } catch (error) {
        unsubscribe();
        throw error;
      }
      return unsubscribe;
    },
    readKnowledgePlan: async (projectId, planId) => {
      requireIdentity(projectId, GUEST_KNOWLEDGE_ID_MAX);
      requireIdentity(planId, GUEST_KNOWLEDGE_ID_MAX);
      const result = await send({ ...envelope, type: 'knowledge-read-plan', id: nextId(), payload: { projectId, planId } });
      if (!result || !('id' in result) || result.id !== planId || !('title' in result) || String(result.title) !== result.title
        || !('body' in result) || String(result.body) !== result.body) {
        throw new HostRequestError('HOST_REJECTED', 'Host did not return a project plan.');
      }
      return { id: result.id, title: result.title, body: result.body };
    },
    openKnowledgePlan: async (projectId, planId) => {
      requireIdentity(projectId, GUEST_KNOWLEDGE_ID_MAX);
      requireIdentity(planId, GUEST_KNOWLEDGE_ID_MAX);
      await send({ ...envelope, type: 'knowledge-open-plan', id: nextId(), payload: { projectId, planId } });
    },
  };
  return {
    calls,
    push: ({ payload }: HostKnowledgeMessage) => {
      const listener = listeners.get(payload.subscriptionId);
      if (listener) emit([listener], payload.snapshot);
    },
    dispose: () => {
      for (const subscriptionId of listeners.keys()) {
        post({ ...envelope, type: 'knowledge-unsubscribe', id: nextId(), payload: { subscriptionId } });
      }
      listeners.clear();
    },
  };
};

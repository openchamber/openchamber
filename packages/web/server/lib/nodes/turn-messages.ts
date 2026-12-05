import { z } from 'zod';

const MEMORY = 5_000;
export const ENQUEUE_GRACE_MS = 2_000;

const inboxEventSchema = z.object({
  type: z.enum(['session.inbox.enqueued', 'session.inbox.delivered']),
  data: z.object({
    sessionID: z.string().min(1),
    inboxID: z.string().min(1),
    item: z.object({ type: z.string() }).passthrough().optional(),
  }).passthrough(),
}).passthrough();

const remember = <Value,>(map: Map<string, Value>, key: string, value: Value) => {
  map.delete(key);
  map.set(key, value);
  if (map.size > MEMORY) map.delete(map.keys().next().value ?? '');
};

export interface EnqueueWatch {
  settle(): Promise<string | null>;
  cancel(): void;
}

export function createTurnMessages({ graceMs = ENQUEUE_GRACE_MS, setTimer = setTimeout, clearTimer = clearTimeout }: {
  graceMs?: number;
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
} = {}) {
  const userItems = new Map<string, string>();
  const delivered = new Map<string, string>();
  const watches = new Map<string, Set<(inboxId: string) => void>>();

  const observe = <Payload,>(payload: Payload) => {
    const parsed = inboxEventSchema.safeParse(payload);
    if (!parsed.success) return;
    const { sessionID, inboxID, item } = parsed.data.data;
    if (parsed.data.type === 'session.inbox.enqueued') {
      if (item?.type !== 'user') return;
      remember(userItems, inboxID, sessionID);
      for (const notify of watches.get(sessionID) ?? []) notify(inboxID);
      return;
    }
    if (userItems.get(inboxID) === sessionID) remember(delivered, sessionID, inboxID);
  };

  const watchEnqueued = (sessionId: string): EnqueueWatch => {
    const seen: string[] = [];
    let wake: (() => void) | null = null;
    const notify = (inboxId: string) => {
      seen.push(inboxId);
      wake?.();
    };
    const listeners = watches.get(sessionId) ?? new Set();
    listeners.add(notify);
    watches.set(sessionId, listeners);
    const cancel = () => {
      listeners.delete(notify);
      if (listeners.size === 0 && watches.get(sessionId) === listeners) watches.delete(sessionId);
    };
    const settle = async () => {
      if (seen.length === 0) {
        await new Promise<void>((resolve) => {
          const timer = setTimer(resolve, graceMs);
          wake = () => {
            clearTimer(timer);
            resolve();
          };
        });
      }
      cancel();
      return seen.length === 1 ? seen[0] ?? null : null;
    };
    return { settle, cancel };
  };

  return {
    observe,
    watchEnqueued,
    turnMessageOf: (sessionId: string) => delivered.get(sessionId) ?? null,
  };
}

export type TurnMessages = ReturnType<typeof createTurnMessages>;

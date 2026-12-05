import { z } from 'zod';

import type { JsonObject, JsonValue } from '../event-stream/contracts.js';
import { isJsonObject } from '../event-stream/guards.js';

const MEMORY = 5_000;
export const ENQUEUE_GRACE_MS = 2_000;
export const TURN_STAMP_FIELD = 'openchamberTurn';

const TERMINAL_TYPES = new Set(['session.execution.succeeded', 'session.execution.failed', 'session.execution.interrupted']);

const sessionEventSchema = z.object({
  type: z.string(),
  data: z.object({
    sessionID: z.string().min(1),
    inboxID: z.string().min(1).optional(),
    item: z.object({ type: z.string() }).passthrough().optional(),
  }).passthrough(),
}).passthrough();

const stampSchema = z.object({ messageID: z.string().min(1).nullable() });
const logEntrySchema = z.object({ id: z.string(), type: z.string() }).passthrough();

const remember = <Value,>(map: Map<string, Value>, key: string, value: Value) => {
  map.delete(key);
  map.set(key, value);
  if (map.size > MEMORY) map.delete(map.keys().next().value ?? '');
};

export type TurnMessage = { known: true; messageId: string | null } | { known: false };

export const turnMessageOfStamp = <Stamp,>(stamp: Stamp): TurnMessage => {
  const parsed = stampSchema.safeParse(stamp);
  return parsed.success ? { known: true, messageId: parsed.data.messageID } : { known: false };
};

export const turnMessageFromLog = <Entries,>(newestFirst: Entries): string | null => {
  const entries = z.array(z.unknown()).safeParse(newestFirst);
  if (!entries.success) return null;
  const log = entries.data.flatMap((entry) => {
    const parsed = logEntrySchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
  const end = log.findIndex((entry) => entry.type === 'idle');
  for (const entry of log.slice(end + 1)) {
    if (entry.type === 'user') return entry.id;
    if (entry.type === 'idle') return null;
  }
  return null;
};

export interface EnqueueWatch {
  settle(): Promise<string | null>;
  cancel(): void;
}

export function createTurnMessages({ graceMs = ENQUEUE_GRACE_MS, setTimer = setTimeout }: {
  graceMs?: number;
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout> | void;
} = {}) {
  const userItems = new Map<string, string>();
  const executions = new Map<string, string[]>();
  const watches = new Map<string, Set<(inboxId: string) => void>>();

  const stamp = (payload: JsonValue): JsonValue => {
    const parsed = sessionEventSchema.safeParse(payload);
    if (!parsed.success || !isJsonObject(payload) || !isJsonObject(payload.data)) return payload;
    const { type, data: { sessionID, inboxID, item } } = parsed.data;
    if (type === 'session.execution.started') {
      remember(executions, sessionID, []);
      return payload;
    }
    if (type === 'session.inbox.enqueued' && inboxID && item?.type === 'user') {
      remember(userItems, inboxID, sessionID);
      for (const notify of watches.get(sessionID) ?? []) notify(inboxID);
      return payload;
    }
    if (type === 'session.inbox.delivered' && inboxID && userItems.get(inboxID) === sessionID) {
      executions.get(sessionID)?.push(inboxID);
      return payload;
    }
    if (!TERMINAL_TYPES.has(type)) return payload;
    const delivered = executions.get(sessionID);
    executions.delete(sessionID);
    if (delivered === undefined) return payload;
    const data: JsonObject = { ...payload.data, [TURN_STAMP_FIELD]: { messageID: delivered.at(-1) ?? null } };
    return { ...payload, data };
  };

  const watchEnqueued = (sessionId: string): EnqueueWatch => {
    const seen: string[] = [];
    const notify = (inboxId: string) => { seen.push(inboxId); };
    const listeners = watches.get(sessionId) ?? new Set();
    listeners.add(notify);
    watches.set(sessionId, listeners);
    const cancel = () => {
      listeners.delete(notify);
      if (listeners.size === 0 && watches.get(sessionId) === listeners) watches.delete(sessionId);
    };
    const settle = async () => {
      await new Promise<void>((resolve) => { setTimer(resolve, graceMs); });
      cancel();
      return seen.length === 1 ? seen[0] ?? null : null;
    };
    return { settle, cancel };
  };

  return { stamp, watchEnqueued };
}

export type TurnMessages = ReturnType<typeof createTurnMessages>;

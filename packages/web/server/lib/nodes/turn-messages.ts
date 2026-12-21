import crypto from 'node:crypto';

import { z } from 'zod';

import type { JsonObject, JsonValue } from '../event-stream/contracts.js';
import { isJsonObject } from '../event-stream/guards.js';

const MEMORY = 5_000;
export const ENQUEUE_GRACE_MS = 2_000;
export const TURN_STAMP_FIELD = 'openchamberTurn';

const TERMINAL_TYPES = new Set(['session.execution.succeeded', 'session.execution.failed', 'session.execution.interrupted']);

const sessionEventSchema = z.object({
  id: z.string().min(1).optional().catch(undefined),
  type: z.string(),
  data: z.object({
    sessionID: z.string().min(1),
    inboxID: z.string().min(1).optional(),
    item: z.object({
      type: z.string(),
      payload: z.object({ metadata: z.object({ source: z.string().optional().catch(undefined) }).passthrough().nullish().catch(undefined) }).passthrough().nullish().catch(undefined),
    }).passthrough().optional(),
  }).passthrough(),
}).passthrough();

const stampSchema = z.object({ messageID: z.string().min(1).nullable(), turnID: z.string().min(1) });

type ItemKind = 'user' | 'report' | 'other';

const kindOf = (item: z.infer<typeof sessionEventSchema>['data']['item']): ItemKind => {
  if (item?.type === 'user') return 'user';
  if (item?.type === 'synthetic' && item.payload?.metadata?.source === 'subagent') return 'report';
  return 'other';
};

const remember = <Value,>(map: Map<string, Value>, key: string, value: Value) => {
  map.delete(key);
  map.set(key, value);
  if (map.size > MEMORY) map.delete(map.keys().next().value ?? '');
};

export interface TurnStamp {
  messageId: string | null;
  turnId: string;
}

export const turnOfStamp = <Stamp,>(stamp: Stamp): TurnStamp | null => {
  const parsed = stampSchema.safeParse(stamp);
  return parsed.success ? { messageId: parsed.data.messageID, turnId: parsed.data.turnID } : null;
};

export interface EnqueueWatch {
  settle(): Promise<string | null>;
  cancel(): void;
}

export interface Admission {
  done(): void;
}

export function createTurnMessages({ graceMs = ENQUEUE_GRACE_MS, setTimer = setTimeout, newTurnId = () => crypto.randomUUID() }: {
  graceMs?: number;
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout> | void;
  newTurnId?: () => string;
} = {}) {
  const itemKinds = new Map<string, ItemKind>();
  const executions = new Map<string, { users: string[]; reports: number }>();
  const answered = new Map<string, string>();
  const watches = new Map<string, Set<(inboxId: string) => void>>();
  const admissions = new Map<string, Set<Promise<void>>>();

  const stamp = (payload: JsonValue): JsonValue => {
    const parsed = sessionEventSchema.safeParse(payload);
    if (!parsed.success || !isJsonObject(payload) || !isJsonObject(payload.data)) return payload;
    const { id, type, data: { sessionID, inboxID, item } } = parsed.data;
    if (type === 'session.execution.started') {
      remember(executions, sessionID, { users: [], reports: 0 });
      return payload;
    }
    if (type === 'session.inbox.enqueued' && inboxID) {
      const kind = kindOf(item);
      remember(itemKinds, inboxID, kind);
      if (kind === 'user') for (const notify of watches.get(sessionID) ?? []) notify(inboxID);
      return payload;
    }
    if (type === 'session.inbox.delivered' && inboxID) {
      const execution = executions.get(sessionID);
      const kind = itemKinds.get(inboxID);
      if (execution && (kind === 'user' || kind === undefined)) execution.users.push(inboxID);
      if (execution && kind === 'report') execution.reports += 1;
      return payload;
    }
    if (!TERMINAL_TYPES.has(type)) return payload;
    const execution = executions.get(sessionID);
    executions.delete(sessionID);
    if (execution === undefined) return payload;
    const own = execution.users.at(-1);
    if (own) remember(answered, sessionID, own);
    const messageID = own ?? (execution.reports > 0 ? answered.get(sessionID) ?? null : null);
    const data: JsonObject = { ...payload.data, [TURN_STAMP_FIELD]: { messageID, turnID: id ?? newTurnId() } };
    return { ...payload, data };
  };

  const admit = (sessionId: string): Admission => {
    let finish: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    const set = admissions.get(sessionId) ?? new Set();
    set.add(pending);
    admissions.set(sessionId, set);
    return {
      done: () => {
        finish();
        set.delete(pending);
        if (set.size === 0 && admissions.get(sessionId) === set) admissions.delete(sessionId);
      },
    };
  };

  const whenAdmitted = async (sessionId: string) => {
    await Promise.all([...(admissions.get(sessionId) ?? [])]);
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

  return { stamp, watchEnqueued, admit, whenAdmitted };
}

export type TurnMessages = ReturnType<typeof createTurnMessages>;

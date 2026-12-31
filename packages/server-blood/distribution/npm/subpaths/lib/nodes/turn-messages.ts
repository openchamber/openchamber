import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { binding } from '../../native.js';
import { isJsonObject } from '../event-stream/guards.js';
import type * as API from '../../../contracts/lib/nodes/turn-messages.js';
export type { Admission, EnqueueWatch, TurnMessages, TurnStamp } from '../../../contracts/lib/nodes/turn-messages.js';

export const TURN_STAMP_FIELD = 'openchamberTurn';
export const ENQUEUE_GRACE_MS = 2000;
const id = z.string().min(1);
const stamp = z.object({ messageID: id.nullable(), turnID: id });
const metadata = z.object({ source: z.string().optional().catch(undefined) }).nullish().catch(undefined);
const payload = z.object({ metadata }).nullish().catch(undefined);
const item = z.object({ type: z.string(), payload }).optional();
const event = z.object({ id: id.optional().catch(undefined), type: z.string(),
  data: z.object({ sessionID: id, inboxID: id.optional(), item }) });
export const turnOfStamp: typeof API.turnOfStamp = input => {
  const parsed = stamp.safeParse(input).data;
  return parsed ? { messageId: parsed.messageID, turnId: parsed.turnID } : null;
};
type State = {
  active: Map<string, { last?: string; report: boolean }>;
  answered: Map<string, string>;
  kinds: Map<string, 'user' | 'other' | 'report'>;
  notify(session: string, inbox: string): void;
};
const accept = binding<(state: State, input: z.output<typeof event>, newId: () => string) =>
  z.output<typeof stamp> | undefined>('spaces.turnStamp');
function subscribe<T>(table: Map<string, Set<T>>, session: string, entry: T) {
  const group = table.get(session) ?? new Set<T>();
  group.add(entry);
  table.set(session, group);
  return () => {
    group.delete(entry);
    if (!group.size && table.get(session) === group) table.delete(session);
  };
}
export const createTurnMessages: typeof API.createTurnMessages = ({
  graceMs = ENQUEUE_GRACE_MS, setTimer = setTimeout, newTurnId = () => randomUUID(),
} = {}) => {
  const waiting = new Map<string, Set<Promise<void>>>();
  const watching = new Map<string, Set<string[]>>();
  const state: State = {
    active: new Map(), answered: new Map(), kinds: new Map(),
    notify(session, inbox) { for (const seen of watching.get(session) ?? []) seen.push(inbox); },
  };
  return {
    stamp(input) {
      const parsed = event.safeParse(input);
      if (!parsed.success || !isJsonObject(input) || !isJsonObject(input.data)) return input;
      const result = accept(state, parsed.data, newTurnId);
      return result ? { ...input, data: { ...input.data, [TURN_STAMP_FIELD]: result } } : input;
    },
    admit(session) {
      const { promise, resolve } = Promise.withResolvers<void>();
      const release = subscribe(waiting, session, promise);
      return { done() { resolve(); release(); } };
    },
    async whenAdmitted(session) { await Promise.all(waiting.get(session) ?? []); },
    watchEnqueued(session) {
      const seen: string[] = [];
      const cancel = subscribe(watching, session, seen);
      return {
        cancel,
        async settle() {
          await new Promise<void>(resolve => { setTimer(resolve, graceMs); });
          cancel();
          return seen.length === 1 ? seen[0] ?? null : null;
        },
      };
    },
  };
};

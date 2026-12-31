import { z } from 'zod';
import { binding } from '../../native.js';
import { keepNewest } from './push-tags.js';
import type * as Turns from '../../../contracts/lib/notifications/turn-push.js';

const requested = z.object({ properties: z.object({ pushOnly: z.literal(true) }) });
const reply = z.object({ properties: z.object({ replyID: z.string().min(1) }) });
const event = z.object({ type: z.string(), properties: z.looseObject({ turnMessage: z.unknown().optional(), turnEndedAt: z.number().optional() }) });
const immediate: Turns.TurnPush = { confirm: async () => true, settled: async () => undefined };
export const remoteTurnTrigger = binding<typeof Turns.remoteTurnTrigger>('account.remoteTrigger');
export const isPushOnly: typeof Turns.isPushOnly = payload => requested.safeParse(payload).success;
export const pushesHere: typeof Turns.pushesHere = (remote, payload) => !remote?.startsWith('node:') || isPushOnly(payload);
export const createTurnDecisions: typeof Turns.createTurnDecisions = (gate, subscribe, sendRemote, now = Date.now) => {
  subscribe?.(end => {
    const { payload, spaceId } = remoteTurnTrigger(end, now());
    sendRemote(payload, spaceId);
  });
  const cache = new Map<string, Promise<Turns.TurnPush | null>>();
  const keyOf = <T>(payload: T, id: string, time?: number) => `${id}\0${time ?? ''}\0${isPushOnly(payload) ? 'requested' : 'observed'}`;
  function decide<T>(payload: T, id: string, remote: string | null, replyId?: string) {
    const turn = event.safeParse(payload).data;
    return gate ? gate(id, remote, turn?.properties.turnMessage, turn?.type === 'session.error' ? 'error' : 'ready', replyId ?? null)
      : Promise.resolve(immediate);
  }
  return {
    start(payload, id, remote, time, take) {
      const replyId = isPushOnly(payload) ? reply.safeParse(payload).data?.properties.replyID : take();
      const decision = decide(payload, id, remote, replyId);
      void decision.catch(() => null);
      cache.set(keyOf(payload, id, time), decision);
      keepNewest(cache, 500);
      return replyId;
    },
    async push(payload, id, remote, send) {
      const key = keyOf(payload, id, event.safeParse(payload).data?.properties.turnEndedAt);
      const pending = cache.get(key) ?? decide(payload, id, remote);
      cache.delete(key);
      const decision = await pending;
      if (decision && await decision.confirm() && await send(decision.deadlineAt)) await decision.settled();
    },
  };
};

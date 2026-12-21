import { z } from 'zod';

export interface TurnPush {
  confirm(): Promise<boolean>;
  settled(): Promise<void>;
  deadlineAt?: number;
}

const pushNow: TurnPush = { confirm: async () => true, settled: async () => undefined };
export type TurnKind = 'ready' | 'error';

export interface RemoteTurnEnd {
  nodeId: string;
  sessionId: string;
  messageId: string;
  turnId: string;
  kind: TurnKind;
  replyId: string | null;
  announcedAt: number | null;
}

export interface TurnPushDependencies {
  gateTurnPush?: (<Stamp>(sessionId: string, remoteKey: string | null, turnStamp: Stamp, kind: TurnKind, replyId: string | null) => Promise<TurnPush | null>) | null;
  subscribeRemoteTurnEnds?: ((listener: (turnEnd: RemoteTurnEnd) => void) => () => void) | null;
}

const pushOnlySchema = z.object({ properties: z.object({ pushOnly: z.literal(true) }) });
const replySchema = z.object({ properties: z.object({ replyID: z.string().min(1) }) });
const turnSchema = z.object({ type: z.string(), properties: z.object({ turnMessage: z.unknown().optional(), turnEndedAt: z.number().optional() }).passthrough() });

const DECISION_MEMORY = 500;

export const isPushOnly = <Payload,>(payload: Payload) => pushOnlySchema.safeParse(payload).success;

export const pushesHere = <Payload,>(remoteKey: string | null, payload: Payload) => !remoteKey?.startsWith('node:') || isPushOnly(payload);

const replyOfTurn = <Payload,>(payload: Payload, takeRemembered: () => string | undefined) => (
  isPushOnly(payload) ? replySchema.safeParse(payload).data?.properties.replyID : takeRemembered()
);

export function createTurnDecisions(
  gate: TurnPushDependencies['gateTurnPush'],
  subscribe: TurnPushDependencies['subscribeRemoteTurnEnds'],
  pushRemote: (payload: ReturnType<typeof remoteTurnTrigger>['payload'], remoteKey: string) => void,
  now: () => number = Date.now,
) {
  subscribe?.((turnEnd) => {
    const { payload, spaceId } = remoteTurnTrigger(turnEnd, now());
    pushRemote(payload, spaceId);
  });
  const decisions = new Map<string, Promise<TurnPush | null>>();
  const keyOf = <Payload,>(payload: Payload, sessionId: string, endedAt: number | undefined) => `${sessionId}\u0000${endedAt ?? ''}\u0000${isPushOnly(payload) ? 'requested' : 'observed'}`;
  const decide = <Payload,>(payload: Payload, sessionId: string, remoteKey: string | null, replyId: string | undefined) => {
    const parsed = turnSchema.safeParse(payload);
    const kind: TurnKind = parsed.data?.type === 'session.error' ? 'error' : 'ready';
    return gate ? gate(sessionId, remoteKey, parsed.data?.properties.turnMessage, kind, replyId ?? null) : Promise.resolve(pushNow);
  };
  return {
    start<Payload>(payload: Payload, sessionId: string, remoteKey: string | null, endedAt: number, takeRemembered: () => string | undefined) {
      const replyId = replyOfTurn(payload, takeRemembered);
      const decision = decide(payload, sessionId, remoteKey, replyId);
      decision.catch(() => null);
      decisions.set(keyOf(payload, sessionId, endedAt), decision);
      if (decisions.size > DECISION_MEMORY) decisions.delete(decisions.keys().next().value ?? '');
      return replyId;
    },
    async push<Payload>(payload: Payload, sessionId: string, remoteKey: string | null, send: (deadlineAt: number | undefined) => Promise<boolean>) {
      const key = keyOf(payload, sessionId, turnSchema.safeParse(payload).data?.properties.turnEndedAt);
      const decision = decisions.get(key) ?? decide(payload, sessionId, remoteKey, undefined);
      decisions.delete(key);
      const turnPush = await decision;
      if (!turnPush || !await turnPush.confirm()) return;
      if (await send(turnPush.deadlineAt)) await turnPush.settled();
    },
  };
}

export interface HubTurnStamp {
  messageID: string;
  turnID: string;
  receivedAt: number;
  announcedAt?: number;
}

export interface RemoteTurnProperties {
  sessionID: string;
  pushOnly: true;
  replyID?: string;
  turnMessage: { hubTurn: HubTurnStamp };
}

export function remoteTurnTrigger(turnEnd: RemoteTurnEnd, receivedAt: number) {
  const hubTurn: HubTurnStamp = { messageID: turnEnd.messageId, turnID: turnEnd.turnId, receivedAt };
  if (turnEnd.announcedAt !== null) hubTurn.announcedAt = turnEnd.announcedAt;
  const properties: RemoteTurnProperties = { sessionID: turnEnd.sessionId, pushOnly: true, turnMessage: { hubTurn } };
  if (turnEnd.replyId !== null) properties.replyID = turnEnd.replyId;
  return { payload: { type: turnEnd.kind === 'ready' ? 'session.idle' : 'session.error', properties }, spaceId: `node:${turnEnd.nodeId}` };
}

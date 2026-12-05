import { z } from 'zod';

import type { JsonValue } from './contracts.js';

type JsonField = JsonValue | undefined;
type AfterPush = () => Promise<void>;
export type TurnKind = 'ready' | 'error';

export interface RemoteTurnEnd {
  nodeId: string;
  sessionId: string;
  messageId: string;
  turnId: string;
  kind: TurnKind;
}

export interface TurnPushDependencies {
  gateTurnPush?: ((sessionId: string, remoteKey: string | null, turnStamp: JsonField, kind: TurnKind) => Promise<AfterPush | null>) | null;
  subscribeRemoteTurnEnds?: ((listener: (turnEnd: RemoteTurnEnd) => void) => () => void) | null;
}

const pushOnlySchema = z.object({ properties: z.object({ pushOnly: z.literal(true) }) });

export const isPushOnly = <Payload,>(payload: Payload) => pushOnlySchema.safeParse(payload).success;

export const gatedPush = async (
  gate: TurnPushDependencies['gateTurnPush'],
  turn: { sessionId: string; remoteKey: string | null; stamp: JsonField; kind: TurnKind },
  push: () => Promise<boolean>,
) => {
  const afterPush = gate ? await gate(turn.sessionId, turn.remoteKey, turn.stamp, turn.kind) : async () => undefined;
  if (afterPush && await push()) await afterPush();
};

export const remoteTurnTrigger = (turnEnd: RemoteTurnEnd) => ({
  payload: {
    type: turnEnd.kind === 'ready' ? 'session.idle' : 'session.error',
    properties: { sessionID: turnEnd.sessionId, pushOnly: true, turnMessage: { hubTurn: { messageID: turnEnd.messageId, turnID: turnEnd.turnId } } },
  },
  spaceId: `node:${turnEnd.nodeId}`,
});

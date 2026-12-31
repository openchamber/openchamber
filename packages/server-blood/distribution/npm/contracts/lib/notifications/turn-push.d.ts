export interface TurnPush {
    confirm(): Promise<boolean>;
    settled(): Promise<void>;
    deadlineAt?: number;
}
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
export declare const isPushOnly: <Payload>(payload: Payload) => boolean;
export declare const pushesHere: <Payload>(remoteKey: string | null, payload: Payload) => boolean;
export declare function createTurnDecisions(gate: TurnPushDependencies['gateTurnPush'], subscribe: TurnPushDependencies['subscribeRemoteTurnEnds'], pushRemote: (payload: ReturnType<typeof remoteTurnTrigger>['payload'], remoteKey: string) => void, now?: () => number): {
    start<Payload>(payload: Payload, sessionId: string, remoteKey: string | null, endedAt: number, takeRemembered: () => string | undefined): string | undefined;
    push<Payload>(payload: Payload, sessionId: string, remoteKey: string | null, send: (deadlineAt: number | undefined) => Promise<boolean>): Promise<void>;
};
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
    turnMessage: {
        hubTurn: HubTurnStamp;
    };
}
export declare function remoteTurnTrigger(turnEnd: RemoteTurnEnd, receivedAt: number): {
    payload: {
        type: string;
        properties: RemoteTurnProperties;
    };
    spaceId: string;
};

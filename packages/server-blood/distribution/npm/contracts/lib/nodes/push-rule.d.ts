import type { RequestHandler } from '../shared/http-contracts.js';
import type { Admission, EnqueueWatch } from './turn-messages.js';
export declare const MACHINE_PUSH_WAIT_MS = 30000;
export declare const MAX_TURN_MARKS = 20;
export type Via = {
    hub: string;
    messageId: string;
    notified: 'hub' | 'machine' | null;
    turn: string | null;
};
type MarkPatch = {
    hub?: string;
    notified?: 'hub' | 'machine' | null;
    turn?: string;
    at?: number;
} | null;
export type ViaPatch = {
    openchamber: {
        via: {
            [messageId: string]: MarkPatch;
        };
    };
};
export declare const viaOf: <Metadata>(metadata: Metadata, messageId: string) => Via | null;
export declare const admissionPatch: <Metadata>(metadata: Metadata, messageId: string, hub: string, now: number) => ViaPatch;
export declare const deliveryPatch: (messageId: string, notified: 'hub' | 'machine', turnId: string) => ViaPatch;
export declare const deliverOnce: (messageId: string, notified: 'hub' | 'machine', turnId: string) => <Metadata>(current: Metadata) => ViaPatch | null;
export declare const isAcknowledged: (via: Via | null, turnId: string) => boolean;
export declare const deliverOnRemote: <Metadata>({ messageId, turnId, hub, read, compareAndSet }: {
    messageId: string;
    turnId: string;
    hub: string;
    read: () => Promise<Metadata>;
    compareAndSet: (expected: Metadata, patch: ViaPatch) => Promise<{
        conflict: boolean;
    }>;
}) => Promise<void>;
export type TurnKind = 'ready' | 'error';
export interface TurnEnd {
    sessionId: string;
    messageId: string;
    turnId: string;
    kind: TurnKind;
    hub: string;
    replyId: string | null;
    announcedAt: number | null;
}
export declare const TURN_END_EVENT = "openchamber:node.turn-end";
export declare const ADMISSION_WAIT_MS = 10000;
export declare const HUB_PUSH_DEADLINE_MS = 20000;
export interface TurnPushGateOptions {
    ownServerId: () => Promise<string | null>;
    readLocalVia: (sessionId: string, messageId: string) => Promise<Via | null>;
    markLocal: (sessionId: string, messageId: string, turnId: string) => Promise<void>;
    readNodeVia: (nodeId: string, sessionId: string, messageId: string) => Promise<Via | null>;
    markNode: (nodeId: string, sessionId: string, messageId: string, turnId: string) => Promise<void>;
    whenAdmitted: (sessionId: string) => Promise<void>;
    announce: (turnEnd: TurnEnd) => void;
    wait: (ms: number) => Promise<void>;
    now?: () => number;
    logger?: {
        warn?: (message: string) => void;
    };
}
export interface TurnPush {
    confirm(): Promise<boolean>;
    settled(): Promise<void>;
    deadlineAt?: number;
}
export declare const pushNow: TurnPush;
export declare function createTurnPushGate({ ownServerId, readLocalVia, markLocal, readNodeVia, markNode, whenAdmitted, announce, wait, now, logger }: TurnPushGateOptions): <Stamp>(sessionId: string, remoteKey: string | null, stamp: Stamp, kind: TurnKind, replyId: string | null) => Promise<TurnPush | null>;
export declare const admittedSessionOf: (method: string, pathname: string) => string | null;
export declare const VIA_MESSAGE_HEADER = "x-openchamber-via-message";
export declare const promptMessageIdOf: <Body>(body: Body) => string | null;
export declare function createViaRecorder({ writeVia, watchEnqueued, admit, logger }: {
    writeVia: (sessionId: string, via: {
        hub: string;
        messageId: string;
    }) => Promise<void>;
    watchEnqueued: (sessionId: string) => EnqueueWatch;
    admit: (sessionId: string) => Admission;
    logger?: {
        warn?: (message: string) => void;
    };
}): RequestHandler;
export {};

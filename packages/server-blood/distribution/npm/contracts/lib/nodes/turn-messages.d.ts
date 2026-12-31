import type { JsonValue } from '../event-stream/contracts.js';
export declare const ENQUEUE_GRACE_MS = 2000;
export declare const TURN_STAMP_FIELD = "openchamberTurn";
export interface TurnStamp {
    messageId: string | null;
    turnId: string;
}
export declare const turnOfStamp: <Stamp>(stamp: Stamp) => TurnStamp | null;
export interface EnqueueWatch {
    settle(): Promise<string | null>;
    cancel(): void;
}
export interface Admission {
    done(): void;
}
export declare function createTurnMessages({ graceMs, setTimer, newTurnId }?: {
    graceMs?: number;
    setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout> | void;
    newTurnId?: () => string;
}): {
    stamp: (payload: JsonValue) => JsonValue;
    watchEnqueued: (sessionId: string) => EnqueueWatch;
    admit: (sessionId: string) => Admission;
    whenAdmitted: (sessionId: string) => Promise<void>;
};
export type TurnMessages = ReturnType<typeof createTurnMessages>;

import type { JsonValue } from '../shared/json-values.js';
export interface EventFields {
    type?: JsonValue | undefined;
    id?: JsonValue | undefined;
    properties?: JsonValue | undefined;
    status?: JsonValue | undefined;
    info?: JsonValue | undefined;
    sessionID?: JsonValue | undefined;
    turnStartedAt?: JsonValue | undefined;
    attempt?: JsonValue | undefined;
    message?: JsonValue | undefined;
    next?: JsonValue | undefined;
    form?: JsonValue | undefined;
    requestID?: JsonValue | undefined;
    formID?: JsonValue | undefined;
    role?: JsonValue | undefined;
    tokens?: JsonValue | undefined;
    total?: JsonValue | undefined;
    cache?: JsonValue | undefined;
    input?: JsonValue | undefined;
    output?: JsonValue | undefined;
    read?: JsonValue | undefined;
    reasoning?: JsonValue | undefined;
    write?: JsonValue | undefined;
}
export declare const isEventObject: (value: unknown) => value is EventFields;
export declare const eventFields: <Value>(value: Value) => (Value & EventFields) | undefined;
export declare const isFiniteNumber: (value: unknown) => value is number;
export declare const readRequestId: <Value>(value: Value) => string;
export declare const extractSessionStatusUpdate: (input: JsonValue | undefined) => {
    sessionId: string;
    type: string;
    turnStartedAt: number | null;
    attempt: number | undefined;
    message: string | undefined;
    next: number | undefined;
} | null;

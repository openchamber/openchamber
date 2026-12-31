import type { JsonObject, JsonValue } from '../shared/json-values.js';
export declare const extractSessionStatus: (payload: JsonObject | undefined) => {
    sessionId: string;
    type: string;
    directory: string;
} | null;
export declare const extractAbortedAssistant: (payload: JsonObject | undefined) => {
    sessionId: string;
} | null;
export declare const extractArchivedSession: (payload: JsonObject | undefined) => string;
export declare const isArchivedSession: (session: JsonValue | undefined) => boolean;
export declare const extractSessionUpdate: (payload: JsonObject | undefined) => {
    sessionId: string;
    directory: string;
    parentID: string;
} | null;

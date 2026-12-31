import type { JsonObject, JsonValue } from '../shared/json-values.js';
interface SessionEvent {
    type?: unknown;
    properties?: {
        info?: {
            parentID?: JsonValue | undefined;
            metadata?: JsonValue | undefined;
        };
    } | undefined;
}
type SessionRecordRead = (sessionId: string, directory: string | undefined, spaceId: string | null) => Promise<JsonObject | null>;
export declare const createSessionParents: (readRecord: SessionRecordRead) => {
    observe: (event: SessionEvent, sessionId: string, directory: string | undefined, spaceId: string | null) => void;
    parentIdFromEvent: (event: SessionEvent) => string | null | undefined;
    parentIdOf: (sessionId: string, directory: string | undefined, spaceId: string | null) => Promise<string | null | undefined>;
    isSquadWorker: (sessionId: string, directory: string | undefined, spaceId: string | null) => Promise<boolean>;
};
export {};

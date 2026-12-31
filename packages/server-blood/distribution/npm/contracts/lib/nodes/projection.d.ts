import type { JsonValue } from '../event-stream/contracts.js';
type ParentOf = (sessionId: string) => string | null;
export declare const projectDelegatedParent: (record: JsonValue, parentOf: ParentOf) => JsonValue;
export declare const projectDelegatedEvent: (payload: JsonValue, parentOf: ParentOf) => JsonValue;
export {};

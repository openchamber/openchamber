import { OpenChamberControlError } from '../openchamber-control/error.js';
import type { MetadataDecider, SessionMetadata } from './session-metadata-store.js';
import type { Application, Response } from '../shared/http-contracts.js';
type MetadataPayload = {
    patch?: unknown;
    expected?: unknown;
    directory?: unknown;
};
export declare function setSessionMetadata(sessionID: string | undefined, payload: MetadataPayload, write: (id: string, patch: SessionMetadata, directory: string) => Promise<SessionMetadata | undefined>): Promise<{
    metadata: SessionMetadata | undefined;
}>;
export declare function compareAndSetSessionMetadata(sessionID: string | undefined, payload: MetadataPayload, update: (id: string, decide: MetadataDecider, directory: string) => Promise<{
    metadata: SessionMetadata | undefined;
}>): Promise<{
    metadata: SessionMetadata | undefined;
    conflict: boolean;
}>;
export declare function registerConditionalMetadataRoute(app: Application, compareAndSet: (id: string | undefined, payload: MetadataPayload) => ReturnType<typeof compareAndSetSessionMetadata>, sendError: (res: Response, error: OpenChamberControlError, fallback: string) => Response): void;
export {};

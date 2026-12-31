import type { PermissionMode } from '../permission-auto-accept/modes.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
export interface StoredSessionState {
    metadata: Record<string, SessionMetadata>;
    modes: ReadonlyMap<string, PermissionMode>;
}
export declare const withoutRetiredMetadataKeys: <Metadata>(metadata: Metadata) => Metadata;
export declare const readStoredSessionState: (getStoredSessionState: (() => Promise<StoredSessionState | null>) | null) => Promise<StoredSessionState | null>;
export declare const withStoredSessionState: <Session>(session: Session, { metadata, modes }: StoredSessionState) => Session;

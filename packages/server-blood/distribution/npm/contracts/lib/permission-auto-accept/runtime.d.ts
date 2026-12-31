import type { JsonValue } from '../shared/json-values.js';
import type { Application } from '../shared/http-contracts.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import type { PermissionMode } from './modes.js';
import type { PermissionAutoAcceptOptions, PermissionDirectory } from './contracts.js';
export declare const sessionModeOf: (metadata: SessionMetadata | null | undefined) => PermissionMode | null;
export declare const withStoredMode: <Metadata extends SessionMetadata | undefined>(metadata: Metadata, mode: PermissionMode | undefined) => Metadata | SessionMetadata;
export declare const withStoredSessionMode: <Session>(session: Session, storedModes: ReadonlyMap<string, PermissionMode>) => Session;
export declare const withSessionMode: (mode: PermissionMode) => (current: SessionMetadata | undefined) => {
    permissions: {
        mode: "ask" | "auto" | "safety";
    };
} | null;
export declare function createPermissionAutoAcceptRuntime({ globalEventHub, readSettingsFromDiskMigrated, persistSettings, buildOpenCodeUrl, getOpenCodeAuthHeaders, readSession, updateMetadata, resolveLegacyEnabledMode, readDefaultMode, legacyClients, }: PermissionAutoAcceptOptions): {
    setSessionMode: (sessionId: JsonValue | undefined, mode: JsonValue | undefined, directory?: PermissionDirectory) => Promise<"ask" | "auto" | "safety">;
    effectiveMode: (sessionId: string, directory: string) => Promise<"ask" | "auto" | "safety" | null>;
    storedModes: () => Promise<ReadonlyMap<string, PermissionMode>>;
    start: () => () => void;
    registerLegacyRoutes: (app: Application) => void | undefined;
};
export type PermissionAutoAcceptRuntime = ReturnType<typeof createPermissionAutoAcceptRuntime>;

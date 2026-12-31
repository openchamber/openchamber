import type { GlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { JsonValue } from '../shared/json-values.js';
import type { MetadataDecider, SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import type { PermissionMode } from './modes.js';
import type { LegacyPermissionClientsOptions } from './legacy-clients.js';
export interface PermissionSettings {
    permissionAutoAccept?: JsonValue;
    permissionDefaultMode?: JsonValue;
}
export type PermissionDirectory = JsonValue | undefined;
export interface StoredPermissionPolicy {
    sessions: Record<string, PermissionMode>;
    revision: number;
}
export interface PermissionAutoAcceptOptions {
    globalEventHub: Pick<GlobalMessageStreamHub, 'subscribeEvent'>;
    readSettingsFromDiskMigrated: () => Promise<PermissionSettings | null | undefined>;
    persistSettings: (changes: {
        permissionAutoAccept: StoredPermissionPolicy;
    }) => Promise<object | void>;
    buildOpenCodeUrl: (path: string, query: string) => string;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    readSession?: ((sessionId: string, directory: string) => Promise<{
        parentID: string | null;
        metadata: SessionMetadata | undefined;
    }>) | undefined;
    updateMetadata: (sessionId: string, decide: MetadataDecider, directory: string) => Promise<{
        changed: boolean;
    } | void>;
    resolveLegacyEnabledMode?: (() => Promise<PermissionMode>) | undefined;
    readDefaultMode?: (() => Promise<JsonValue | undefined>) | undefined;
    legacyClients?: Pick<LegacyPermissionClientsOptions, 'sessionIndex' | 'broadcast' | 'announceRetryMs' | 'allowedModes'> | null | undefined;
}

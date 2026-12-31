import type { GlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { SessionIndex } from '../session-index/index.js';
import type { Application } from '../shared/http-contracts.js';
import type { JsonValue } from '../shared/json-values.js';
import type { PermissionMode } from './modes.js';
type Modes = Record<string, PermissionMode>;
interface ModesSnapshot {
    sessions: Record<string, boolean>;
    modes: Modes;
    revision?: number;
}
export type LegacyPermissionEvent = {
    type: 'openchamber:permission-auto-accept.updated';
    properties: ModesSnapshot;
} | {
    type: 'openchamber:permission-auto-accept.left-for-user';
    properties: {
        permissionId: string;
        sessionId: string;
        directory: string | null;
    };
};
export interface LegacyPermissionClientsOptions {
    setSessionMode: (sessionId: string, mode: JsonValue | undefined, directory?: string) => Promise<PermissionMode>;
    sessionIndex: Pick<SessionIndex, 'whenSettled' | 'entries' | 'touch'>;
    storedModes: () => Promise<ReadonlyMap<string, PermissionMode>>;
    globalEventHub: Pick<GlobalMessageStreamHub, 'subscribeEvent'>;
    broadcast: (event: LegacyPermissionEvent) => void;
    announceRetryMs?: number;
    allowedModes?: () => readonly PermissionMode[] | null;
}
export declare function createLegacyPermissionClients({ setSessionMode, sessionIndex, storedModes, globalEventHub, broadcast, announceRetryMs, allowedModes }: LegacyPermissionClientsOptions): {
    start: () => () => void;
    registerRoutes(app: Application): void;
};
export {};

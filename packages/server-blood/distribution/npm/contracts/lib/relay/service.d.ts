import type { Server } from 'node:http';
import type { Application } from '../shared/http-contracts.js';
import type { RelaySigningDependencies } from './signing-key.js';
import type { RelayLegacySettings, RelayPublicJwk } from './key-store.js';
import type { RelayHostLock } from './host-lock.js';
import type { UpdateSettingsFromDisk } from '../settings/settings-write-queue.js';
export interface RelayServiceDependencies extends RelaySigningDependencies {
    readSettings: () => Promise<RelayLegacySettings>;
    updateSettingsFromDisk: UpdateSettingsFromDisk;
    getLocalPort: () => number;
    hasRelayDemand?: () => Promise<boolean>;
    hostLock?: RelayHostLock | null;
    allowPassiveHost?: boolean;
    onShareState?: (shareId: string) => void;
    onHookEvent?: () => void;
    logger?: Pick<Console, 'warn'>;
}
export interface RelayServiceStatus {
    state: string;
    lastError: string | null;
    connectedClients: number;
    identityConflict?: boolean;
}
export interface RelayPairingCandidate {
    type: 'relay';
    relayUrl: string;
    serverId: string;
    hostEncPubJwk: RelayPublicJwk;
    priority: number;
}
export interface RelayStatus {
    enabled: boolean;
    state: string;
    serverId: string;
    connectedClients: number;
    relayUrl: string;
    relayUrlLocked: boolean;
    blockedByEnterprise: boolean;
    identityConflict: boolean | undefined;
    lastError?: string;
}
export declare const DEFAULT_RELAY_URL = "wss://relay.openchamber.dev/ws";
export declare const normalizeRelayUrl: (value: string | null | undefined) => string;
export declare const pinnedRelayUrl: () => string | null;
export declare const relayBlockedByEnterprise: () => boolean;
export declare const createRelayService: ({ crypto, readSettings, updateSettingsFromDisk, relayKeyStore, getLocalPort, hasRelayDemand, hostLock, allowPassiveHost, onShareState, onHookEvent, logger, }: RelayServiceDependencies) => {
    registerRoutes: (app: Application, server: Server) => void;
    startIfEnabled: () => Promise<void>;
    reconcile: () => Promise<void>;
    stop: () => Promise<void>;
    getStatus: () => Promise<RelayStatus>;
    getServerId: () => Promise<string>;
    getRelayIdentity: () => Promise<import("./identity.js").RelayIdentity>;
    resetIdentity: () => Promise<void>;
    getPairingCandidate: () => Promise<RelayPairingCandidate | null>;
    getRouteCandidate: () => Promise<RelayPairingCandidate | null>;
    subscribeState: (listener: (state: RelayServiceStatus['state']) => void) => () => boolean;
    ensureEnabledForPairing: () => Promise<RelayPairingCandidate>;
};

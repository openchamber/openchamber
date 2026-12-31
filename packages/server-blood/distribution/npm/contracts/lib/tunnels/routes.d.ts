import type { Application } from '../shared/http-contracts.js';
import type { SettingsDocument } from '../settings/settings-helpers.js';
import type { TunnelController } from './contracts.js';
import type { createTunnelService } from './index.js';
import type { createTunnelProviderRegistry } from './registry.js';
import type { createTunnelAuth } from './tunnel-auth.js';
import type { createManagedTunnelConfigRuntime } from './managed-config.js';
import type { createSettingsNormalizationRuntime } from '../settings/settings-normalization-runtime.js';
import type * as tunnelTypes from './types.js';
type ManagedConfigRuntime = ReturnType<typeof createManagedTunnelConfigRuntime>;
type SettingsNormalizationRuntime = ReturnType<typeof createSettingsNormalizationRuntime>;
export interface TunnelRoutesDependencies {
    crypto: Pick<typeof import('node:crypto'), 'randomUUID'>;
    URL: typeof URL;
    tunnelService: ReturnType<typeof createTunnelService>;
    tunnelProviderRegistry: ReturnType<typeof createTunnelProviderRegistry>;
    tunnelAuthController: ReturnType<typeof createTunnelAuth>;
    hasUiPassword: boolean;
    readSettingsFromDiskMigrated: () => Promise<SettingsDocument>;
    readManagedRemoteTunnelConfigFromDisk: ManagedConfigRuntime['readManagedRemoteTunnelConfigFromDisk'];
    normalizeTunnelProvider: typeof tunnelTypes.normalizeTunnelProvider;
    normalizeTunnelMode: typeof tunnelTypes.normalizeTunnelMode;
    normalizeOptionalPath: typeof tunnelTypes.normalizeOptionalPath;
    normalizeManagedRemoteTunnelHostname: SettingsNormalizationRuntime['normalizeManagedRemoteTunnelHostname'];
    normalizeTunnelBootstrapTtlMs: (value: SettingsDocument[string]) => number | null;
    normalizeTunnelSessionTtlMs: (value: SettingsDocument[string]) => number;
    isSupportedTunnelMode: typeof tunnelTypes.isSupportedTunnelMode;
    upsertManagedRemoteTunnelToken: ManagedConfigRuntime['upsertManagedRemoteTunnelToken'];
    resolveManagedRemoteTunnelToken: ManagedConfigRuntime['resolveManagedRemoteTunnelToken'];
    TUNNEL_MODE_MANAGED_REMOTE: typeof tunnelTypes.TUNNEL_MODE_MANAGED_REMOTE;
    TUNNEL_PROVIDER_CLOUDFLARE: typeof tunnelTypes.TUNNEL_PROVIDER_CLOUDFLARE;
    TunnelServiceError: typeof tunnelTypes.TunnelServiceError;
    getActivePort: () => number;
    getRuntimeManagedRemoteTunnelHostname: () => string | undefined;
    setRuntimeManagedRemoteTunnelHostname: (value: string | undefined) => void;
    getRuntimeManagedRemoteTunnelToken: () => string;
    setRuntimeManagedRemoteTunnelToken: (value: string) => void;
    getActiveTunnelController: () => TunnelController | null;
    setActiveTunnelController: (value: TunnelController | null) => void;
}
export interface NormalizedTunnelRouteRequest {
    provider: string;
    mode: string;
    intent?: string | undefined;
    hostname?: string | undefined;
    token: string;
    configPath?: string | null | undefined;
    httpsPort?: unknown;
    selectedPresetId?: string;
    selectedPresetName?: string;
}
export declare const createTunnelRoutesRuntime: (dependencies: TunnelRoutesDependencies) => {
    registerRoutes: (app: Application) => void;
    startTunnelWithNormalizedRequest: ({ provider, mode, intent, hostname, token, configPath, httpsPort, selectedPresetId, selectedPresetName, }: NormalizedTunnelRouteRequest) => Promise<{
        publicUrl: string;
        mode: string;
        provider: string;
        providerMetadata: import("./contracts.js").TunnelProviderMetadata | null;
    }>;
};
export {};

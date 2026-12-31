import type { createSettingsNormalizationRuntime } from '../settings/settings-normalization-runtime.js';
export interface ManagedRemoteTunnelPreset {
    id: string;
    name: string;
    hostname: string;
}
export interface ManagedRemoteTunnelEntry extends ManagedRemoteTunnelPreset {
    token: string;
    updatedAt: number;
}
export interface ManagedRemoteTunnelConfig {
    version: number;
    tunnels: ManagedRemoteTunnelEntry[];
}
export interface ManagedRemoteTunnelTokenInput {
    id: unknown;
    name: unknown;
    hostname: unknown;
    token: unknown;
}
export interface ManagedTunnelConfigDependencies<PresetInput> {
    fsPromises: Pick<typeof import('node:fs/promises'), 'mkdir' | 'writeFile' | 'readFile'>;
    path: Pick<typeof import('node:path'), 'dirname'>;
    normalizeManagedRemoteTunnelHostname: ReturnType<typeof createSettingsNormalizationRuntime>['normalizeManagedRemoteTunnelHostname'];
    normalizeManagedRemoteTunnelPresets: (value: PresetInput) => ManagedRemoteTunnelPreset[] | undefined;
    constants: {
        CLOUDFLARE_MANAGED_REMOTE_TUNNELS_FILE_PATH: string;
        CLOUDFLARE_LEGACY_NAMED_TUNNELS_FILE_PATH: string;
        CLOUDFLARE_MANAGED_REMOTE_TUNNELS_VERSION: number;
    };
}
export declare const createManagedTunnelConfigRuntime: <PresetInput>(deps: ManagedTunnelConfigDependencies<PresetInput>) => {
    readManagedRemoteTunnelConfigFromDisk: () => Promise<{
        version: number;
        tunnels: ManagedRemoteTunnelEntry[];
    }>;
    syncManagedRemoteTunnelConfigWithPresets: (presets: PresetInput) => Promise<void>;
    upsertManagedRemoteTunnelToken: ({ id, name, hostname, token }: ManagedRemoteTunnelTokenInput) => Promise<void>;
    resolveManagedRemoteTunnelToken: ({ presetId, hostname }: {
        presetId: string;
        hostname: string | undefined;
    }) => Promise<string>;
};

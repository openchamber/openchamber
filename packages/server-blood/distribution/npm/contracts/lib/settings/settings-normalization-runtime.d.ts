import type osModule from 'node:os';
import type pathModule from 'node:path';
import type { SettingsDocument } from './settings-helpers.js';
import type { ManagedRemoteTunnelPreset } from '../tunnels/managed-config.js';
export interface SettingsNormalizationDependencies {
    os: Pick<typeof osModule, 'homedir'>;
    path: Pick<typeof pathModule, 'join' | 'resolve' | 'posix'>;
    processLike: {
        platform: string;
    };
    canonicalPaths?: {
        of: (value: string) => string;
        refresh: (values: string[]) => Promise<void>;
    };
    tunnelBootstrapTtlDefaultMs: number;
    tunnelBootstrapTtlMinMs: number;
    tunnelBootstrapTtlMaxMs: number;
    tunnelSessionTtlDefaultMs: number;
    tunnelSessionTtlMinMs: number;
    tunnelSessionTtlMaxMs: number;
}
export interface SettingsProject {
    id: string;
    path: string;
    membershipVersion?: number;
    label?: string;
    labelSource?: 'manual' | 'auto';
    icon?: string;
    iconImage?: {
        mime: string;
        updatedAt: number;
        source: 'custom' | 'auto';
    } | null;
    iconBackground?: string | null;
    color?: string;
    defaultAgent?: string;
    defaultModel?: string;
    defaultVariant?: string;
    addedAt?: number;
    lastOpenedAt?: number;
    sidebarCollapsed?: boolean;
}
export interface SettingsModelRef {
    providerID: string;
    modelID: string;
}
export interface SettingsSkillCatalog {
    id: string;
    label: string;
    source: string;
    subpath?: string;
    gitIdentityId?: string;
}
export declare const createSettingsNormalizationRuntime: (dependencies: SettingsNormalizationDependencies) => {
    normalizeDirectoryPath: <Value>(value: Value) => Value extends string ? string : Value;
    normalizePathForPersistence: <Value>(value: Value, options?: {
        resolveRealpath?: boolean;
    }) => Value extends string ? string : Value;
    normalizeSettingsPaths: (input: SettingsDocument[string]) => {
        settings: Record<string, unknown>;
        changed: boolean;
    };
    refreshCanonicalPaths: (...documents: SettingsDocument[]) => Promise<void>;
    normalizeTunnelBootstrapTtlMs: (value: SettingsDocument[string]) => number | null;
    normalizeTunnelSessionTtlMs: (value: SettingsDocument[string]) => number;
    normalizeManagedRemoteTunnelHostname: (value: SettingsDocument[string]) => string | undefined;
    normalizeManagedRemoteTunnelPresets: (value: SettingsDocument[string]) => ManagedRemoteTunnelPreset[] | undefined;
    normalizeManagedRemoteTunnelPresetTokens: (value: SettingsDocument[string]) => Record<string, string> | undefined;
    isUnsafeSkillRelativePath: (value: SettingsDocument[string]) => boolean;
    normalizeStringArray: (input: SettingsDocument[string]) => string[];
    sanitizeModelRefs: (input: SettingsDocument[string], limit: number) => SettingsModelRef[] | undefined;
    sanitizeSkillCatalogs: (input: SettingsDocument[string]) => SettingsSkillCatalog[] | undefined;
    sanitizeProjects: (input: SettingsDocument[string]) => SettingsProject[] | undefined;
};

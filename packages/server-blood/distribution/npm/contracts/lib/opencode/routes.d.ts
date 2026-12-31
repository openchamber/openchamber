import 'express';
import type { Application } from '../shared/http-contracts.js';
import type { JsonObject } from '../shared/json-values.js';
import type { createOpenCodeResolutionRuntime } from './opencode-resolution-runtime.js';
import type { resolveOpenCodeUpgradeCapability } from './upgrade-capability.js';
import type { OpenCodeCompatibility } from './compatibility.js';
import type { getProviderSources, removeProviderConfig, upsertProviderConfig } from './providers.js';
import type { createProjectDirectoryRuntime } from '../projects/project-directory-runtime.js';
import type { SettingsSurface } from '../settings/settings-files.js';
export interface OpenCodeRouteDependencies<Settings extends {
    opencodeBinary?: unknown;
} | null, SettingsResponse> {
    crypto: typeof import('node:crypto');
    getOpenCodeResolutionSnapshot: ReturnType<typeof createOpenCodeResolutionRuntime>['getOpenCodeResolutionSnapshot'];
    getOpenCodeUpgradeCapability: () => ReturnType<typeof resolveOpenCodeUpgradeCapability>;
    upgradeOpenCodeCli: () => Promise<void>;
    getOpenCodeCompatibility: () => Promise<OpenCodeCompatibility>;
    installOpenCodeV2: () => Promise<void>;
    formatSettingsResponse: (settings: Settings) => SettingsResponse;
    readSettingsFromDiskMigrated: (options?: {
        surface?: SettingsSurface | null;
    }) => Promise<Settings>;
    takeSetAsideSettingsFiles: () => string[];
    persistSettings: (update: JsonObject, options?: {
        surface?: SettingsSurface | null;
        client?: string | null;
    }) => Promise<SettingsResponse>;
    resolveProjectDirectory: ReturnType<typeof createProjectDirectoryRuntime>['resolveProjectDirectory'];
    getProviderSources: typeof getProviderSources;
    removeProviderConfig: typeof removeProviderConfig;
    upsertProviderConfig: typeof upsertProviderConfig;
    buildOpenCodeUrl: (route: string, prefix: string) => string;
    getOpenCodeAuthHeaders: () => Record<string, string>;
}
export declare const registerOpenCodeRoutes: <Settings extends {
    opencodeBinary?: unknown;
} | null, SettingsResponse>(app: Application, dependencies: OpenCodeRouteDependencies<Settings, SettingsResponse>) => void;

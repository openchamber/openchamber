import type { createSettingsRuntime } from '../settings/settings-runtime.js';
import type { Application } from '../shared/http-contracts.js';
export declare function registerProviderIcons(app: Application, storage: Pick<ReturnType<typeof createSettingsRuntime>, 'readSettingsFromDiskMigrated' | 'persistResolvedSettings'>): void;

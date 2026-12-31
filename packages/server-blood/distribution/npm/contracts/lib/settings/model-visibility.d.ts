import type { Application } from '../shared/http-contracts.js';
import type { createSettingsRuntime } from './settings-runtime.js';
export declare function registerModelVisibility(app: Application, storage: Pick<ReturnType<typeof createSettingsRuntime>, 'readSettingsFromDiskMigrated' | 'persistResolvedSettings'>): void;

import { createThemeFolderWatch } from '../appearance/theme-watch.js';
import type { createSettingsRuntime } from '../settings/settings-runtime.js';
import type { SettingsChange } from '../settings/settings-profile-sync.js';
type SettingsRuntime = ReturnType<typeof createSettingsRuntime>;
type ThemeWatchOptions = Parameters<typeof createThemeFolderWatch>[0];
type FolderWatchDependencies = Pick<ThemeWatchOptions, 'fsPromises' | 'path'> & {
    settingsRuntime: Pick<SettingsRuntime, 'watchSettingsFiles' | 'reconcileExternalSettings' | 'subscribeSettingsChanges'>;
    customThemesDir?: string | null;
};
export declare const createFeatureFolderWatches: () => {
    start: (dependencies: FolderWatchDependencies, announceChange: (type: string, properties?: SettingsChange) => void) => Promise<void>;
    stop: () => void;
};
export {};

import type { SettingsSurface } from './settings-files.js';
import type { createExclusiveSettingsSave } from './settings-exclusive-save.js';
import type { SettingsDocument } from './settings-helpers.js';
type ReadOptions = {
    surface?: SettingsSurface | null;
};
export declare const createMigratedSettingsReader: ({ cleanupTempFiles, readSettings, readMigratedSettings, writeSettings, exclusive }: {
    exclusive: Pick<ReturnType<typeof createExclusiveSettingsSave>, 'withLock' | 'exclusiveSave'>;
    cleanupTempFiles: () => Promise<void>;
    readSettings: (options?: ReadOptions) => Promise<SettingsDocument>;
    readMigratedSettings: (options?: ReadOptions) => Promise<{
        settings: SettingsDocument;
        writable: boolean;
    }>;
    writeSettings: (settings: SettingsDocument) => Promise<void>;
}) => {
    readSettingsFromDiskMigrated: ({ surface }?: ReadOptions) => Promise<SettingsDocument>;
    enqueue: <Result>(write: () => Promise<Result>) => Promise<Result>;
    updateSettingsFromDisk: import("./settings-write-queue.js").UpdateSettingsFromDisk;
};
export {};

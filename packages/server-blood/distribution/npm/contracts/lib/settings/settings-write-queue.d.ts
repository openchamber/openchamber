import type { SettingsDocument } from './settings-helpers.js';
export type UpdateSettingsFromDisk = <Next extends SettingsDocument>(mutate: (current: SettingsDocument) => Next | Promise<Next>) => Promise<Next>;
export declare const createSettingsWriteQueue: (readSettingsFromDiskMigrated: () => Promise<SettingsDocument>, writeSettingsToDisk: (settings: SettingsDocument) => Promise<void>, exclusiveSave: <Result>(save: () => Promise<Result>) => Promise<Result>) => {
    enqueue: <Result>(write: () => Promise<Result>) => Promise<Result>;
    updateSettingsFromDisk: UpdateSettingsFromDisk;
    isIdle: () => boolean;
};

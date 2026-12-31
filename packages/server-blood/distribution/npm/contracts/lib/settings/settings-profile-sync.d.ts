import type { SettingsDocument } from './settings-helpers.js';
import { type PreferenceFields, type PreferenceReadResult } from './settings-files.js';
import { type SettingsFileChange } from './settings-file-state.js';
export declare const MACHINE_BOUND_PROFILE_KEYS: Set<string>;
export type ProfileValue = SettingsDocument[string];
export type ProfileUnits = Record<string, ProfileValue>;
export type SettingsChange = SettingsFileChange & {
    origin: 'save' | 'import' | 'external';
    client?: string;
};
export declare const isSyncableProfileKey: (key: string) => boolean;
export type ProfileApplication = {
    fields: PreferenceFields;
    changedKeys: string[];
};
export declare const profileUnitsOf: (fields: PreferenceFields) => ProfileUnits;
export declare const profileRevisionOf: (units: ProfileUnits) => string;
export declare const hasOnlyStartupProfileDefaults: (units: ProfileUnits) => boolean;
export declare const applyProfileUnits: (previous: PreferenceFields, units: ProfileUnits, now: number) => ProfileApplication;
type ProfileSyncDependencies = {
    enqueue: <Result>(task: () => Promise<Result>) => Promise<Result>;
    exclusive: {
        exclusiveSave: <Result>(save: (attempt: number) => Promise<Result>) => Promise<Result>;
    };
    settingsFileState: {
        readForWrite: (source: 'settings') => Promise<{
            document?: SettingsDocument | undefined;
            revision?: number | undefined;
        }>;
        validate: (source: 'settings' | 'preferences', text: string) => void;
    };
    readPreferenceFields: () => Promise<PreferenceReadResult>;
    writeJsonFileAtomic: (filePath: string, text: string, options: {
        expectedRevision: number;
    }) => Promise<void>;
    settingsFilePath: string;
    preferencesFilePath: string;
    applyRuntimeSettings: (before: SettingsDocument, after: SettingsDocument, changedKeys: string[]) => Promise<void> | void;
};
export type ProfileImportResult = {
    result: 'applied';
    revision: string;
} | {
    result: 'changed';
} | {
    result: 'rejected';
};
export declare const createProfileSync: (deps: ProfileSyncDependencies) => {
    readProfile: () => Promise<{
        units: ProfileUnits;
        revision: string;
    }>;
    importProfile: (units: ProfileUnits, expectedRevision: string | null) => Promise<ProfileImportResult>;
    notify: (change: SettingsChange) => void;
    subscribe(listener: (change: SettingsChange) => void): () => void;
};
export declare const changeOfSave: (changedKeys: string[], client: string | null) => SettingsChange;
export {};

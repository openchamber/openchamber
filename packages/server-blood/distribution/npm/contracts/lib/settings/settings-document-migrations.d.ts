import type { SettingsDocument } from './settings-helpers.js';
export declare const migrateSettingsRemoveApprovedDirectories: (current: SettingsDocument) => {
    settings: {
        [x: string]: unknown;
    };
    changed: boolean;
};
export declare const migrateSettingsDocument: (current: SettingsDocument) => {
    settings: {
        [x: string]: unknown;
    };
    changed: boolean;
};

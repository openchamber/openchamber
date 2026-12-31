import type fsModule from 'node:fs';
import type pathModule from 'node:path';
import type { SettingsDocument } from './settings-helpers.js';
import type { Query } from '../shared/http-contracts.js';
export type SettingsSurface = 'web' | 'desktop' | 'vscode' | 'mobile';
export interface PreferenceField {
    value?: SettingsDocument[string];
    updatedAt: number;
    surfaces?: Partial<Record<SettingsSurface, {
        value: SettingsDocument[string];
        updatedAt: number;
    }>>;
}
export type PreferenceFields = Record<string, PreferenceField>;
export type PreferencesParseResult = {
    ok: false;
    reason: string;
} | {
    ok: true;
    fields: PreferenceFields;
};
export interface PreferencesWriteOptions {
    surface?: SettingsSurface | null;
    changedKeys?: Iterable<string> | null;
}
export type PreferenceReadResult = {
    status: 'missing';
    revision?: number;
} | {
    status: 'failed';
    fields?: PreferenceFields | undefined;
    revision?: number;
} | {
    status: 'ok';
    fields: PreferenceFields;
    revision: number;
    missing: boolean | undefined;
};
export declare const SETTINGS_TEMP_FILE_GRACE_MS = 60000;
export type SettingsTempFileIdentity = {
    basename: string;
    pid: number;
    createdAt: number;
};
export declare const parseSettingsTempFile: (name: string, basenames?: readonly string[]) => SettingsTempFileIdentity | null;
export declare const isAbandonedSettingsTempFile: (name: string, now: number, basenames?: readonly string[]) => boolean;
export declare const isBlankSettingsText: (text: string) => boolean;
export declare const isProfileSettingsKey: (key: string) => boolean;
export declare const isDeviceSettingsKey: (key: string) => boolean;
export declare const isNotifiableSettingsKey: (key: string) => boolean;
export declare const normalizeSettingsSurface: (value: SettingsDocument[string]) => SettingsSurface | null;
export declare const settingsSurfaceOf: (req: {
    query?: Query;
    get?(header: string): string | string[] | undefined;
}) => SettingsSurface | null;
export declare const preferencesFilePathFor: (settingsFilePath: string, path: Pick<typeof pathModule, 'join' | 'dirname'>) => string;
export declare const parsePreferencesDocument: (raw: string) => PreferencesParseResult;
export declare const serializePreferencesDocument: (fields: PreferenceFields) => string;
export declare const flattenPreferences: (fields: PreferenceFields, surface?: SettingsSurface | null) => SettingsDocument;
export declare const buildPreferencesFields: (previousFields: PreferenceFields, document: SettingsDocument, now: number, { surface, changedKeys }?: PreferencesWriteOptions) => PreferenceFields;
export declare const instancePartOf: (document: SettingsDocument) => SettingsDocument;
export declare const profilePartOf: (document: SettingsDocument) => SettingsDocument;
export declare const legacySettingsDocumentOf: (document: SettingsDocument, preferenceFields: PreferenceFields) => SettingsDocument;
export declare const seedPreferencesFrom: (document: SettingsDocument, now: number) => PreferenceFields;
export declare const readMergedSettingsSync: ({ fs, path, settingsFilePath }: {
    fs: Pick<typeof fsModule, 'readFileSync'>;
    path: Pick<typeof pathModule, 'join' | 'dirname'>;
    settingsFilePath: string;
}) => SettingsDocument;

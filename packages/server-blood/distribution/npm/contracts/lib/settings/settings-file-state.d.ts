import { createFolderChangeWatch } from '../fs/folder-change-watch.js';
import type { PreferenceFields } from './settings-files.js';
import type { SettingsDocument, createSettingsHelpers } from './settings-helpers.js';
import type { FolderWatchTimer, FolderWatchTimers } from '../fs/folder-change-watch.js';
import type fsModule from 'node:fs/promises';
import type pathModule from 'node:path';
import { type PublishTargetFs } from './settings-publication.js';
type SettingsFileSource = 'settings' | 'preferences';
export declare class SettingsWriteConflict extends Error {
}
export interface SettingsFileChange {
    source: SettingsFileSource;
    changedKeys: string[];
}
type FileReadResult<Document> = {
    status: 'missing';
    document?: undefined;
    revision?: undefined;
    missing?: undefined;
} | {
    status: 'failed';
    document: Document | undefined;
    revision?: undefined;
    missing: boolean;
} | {
    status: 'ok';
    document: Document;
    revision: number;
    missing?: boolean;
};
interface SettingsFileStateOptions {
    fsPromises: Pick<typeof fsModule, 'readFile' | 'rename'> & PublishTargetFs;
    path: Pick<typeof pathModule, 'dirname' | 'basename'>;
    settingsFilePath: string;
    preferencesFilePath: string;
    sanitizeSettingsUpdate: ReturnType<typeof createSettingsHelpers>['sanitizeSettingsUpdate'];
    logger?: Pick<Console, 'warn'>;
}
type SettingsWatchOptions<Timer extends FolderWatchTimer> = {
    onChange: (change: SettingsFileChange) => void | Promise<void>;
    pollMs?: number;
    timers?: FolderWatchTimers<Timer>;
    fsWatch?: Parameters<typeof createFolderChangeWatch>[0]['fsWatch'];
};
export declare const createSettingsFileState: ({ fsPromises, path, settingsFilePath, preferencesFilePath, sanitizeSettingsUpdate, logger, }: SettingsFileStateOptions) => {
    read: {
        (source: 'settings'): Promise<FileReadResult<SettingsDocument>>;
        (source: 'preferences'): Promise<FileReadResult<PreferenceFields>>;
        (source: SettingsFileSource): Promise<FileReadResult<SettingsDocument | PreferenceFields>>;
    };
    readForWrite: {
        (source: 'settings'): Promise<FileReadResult<SettingsDocument>>;
        (source: 'preferences'): Promise<FileReadResult<PreferenceFields>>;
        (source: SettingsFileSource): Promise<FileReadResult<SettingsDocument | PreferenceFields>>;
    };
    validate: (source: SettingsFileSource, text: string) => void;
    acknowledge: (filePath: string, text: string, { expectedRevision }?: {
        expectedRevision?: number | null;
    }) => void;
    watch: <Timer extends FolderWatchTimer = NodeJS.Timeout>({ onChange, pollMs, ...options }: SettingsWatchOptions<Timer>) => {
        ready: Promise<void>;
        check: () => Promise<void>;
        stop: () => void;
    };
    readReported: {
        (source: 'settings'): SettingsDocument | undefined;
        (source: 'preferences'): PreferenceFields | undefined;
    };
    readAccepted: {
        (source: 'settings'): SettingsDocument | undefined;
        (source: 'preferences'): PreferenceFields | undefined;
    };
    hasUnreportedChanges: (source: SettingsFileSource) => boolean;
    getRevision: (source: SettingsFileSource) => number;
    getPendingChangedKeys: (source: SettingsFileSource) => string[];
    markReported: (source: SettingsFileSource, revision: number) => void;
    isUnreadable: (source: SettingsFileSource) => boolean;
    takeSetAsideFiles: () => string[];
    readAuthoritativeSettings: () => Promise<SettingsDocument>;
    readAuthoritativeSkillCatalogs: () => Promise<SettingsDocument['skillCatalogs']>;
};
export {};

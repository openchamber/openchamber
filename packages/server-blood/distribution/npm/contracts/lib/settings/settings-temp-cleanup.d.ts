import type fsModule from 'node:fs/promises';
import type pathModule from 'node:path';
import { type PublishTargetFs } from './settings-publication.js';
type TempCleanupFs = Pick<typeof fsModule, 'readdir' | 'rm' | 'lstat'> & PublishTargetFs;
export declare const cleanupOrphanedSettingsTempFiles: ({ fsPromises, path, settingsFilePath, preferencesFilePath, now, }: {
    fsPromises: TempCleanupFs;
    path: Pick<typeof pathModule, 'dirname' | 'join' | 'basename'>;
    settingsFilePath: string;
    preferencesFilePath: string;
    now?: number;
}) => Promise<void>;
export {};

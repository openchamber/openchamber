import type { createSettingsFileState } from './settings-file-state.js';
import type fsModule from 'node:fs/promises';
import type pathModule from 'node:path';
export declare const backupHiddenLegacyProfile: ({ fsPromises, path, settingsFilePath, settingsFileState, replaceFile, flushToDisk }: {
    fsPromises: Pick<typeof fsModule, 'readFile' | 'writeFile' | 'rm'>;
    path: Pick<typeof pathModule, 'join' | 'dirname'>;
    settingsFilePath: string;
    settingsFileState: Pick<ReturnType<typeof createSettingsFileState>, 'readAccepted'>;
    replaceFile: (tmp: string, target: string) => Promise<void>;
    flushToDisk: (filePath: string) => Promise<void>;
}, nextText: string) => Promise<void>;

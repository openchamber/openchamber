import type fsModule from 'node:fs/promises';
type ReplaceFs = Pick<typeof fsModule, 'open' | 'rename' | 'copyFile' | 'rm'>;
export declare const createSettingsFileReplace: (fsPromises: ReplaceFs) => {
    replaceFile: (tmp: string, target: string) => Promise<void>;
    flushToDisk: (filePath: string) => Promise<void>;
};
export {};

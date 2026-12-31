import fs from 'node:fs/promises';
import { createFolderChangeWatch } from '../fs/folder-change-watch.js';
type FolderWatchOptions = Parameters<typeof createFolderChangeWatch>[0];
type PackageWatchOptions = {
    listFolderInstalls: () => Promise<string[]>;
    onChange: (root: string) => void;
    pollMs?: number;
    fsPromises?: typeof fs;
    fsWatch?: FolderWatchOptions['fsWatch'];
    timers?: FolderWatchOptions['timers'];
};
export declare const createGuestPackageWatch: ({ listFolderInstalls, onChange, pollMs, fsPromises, fsWatch, timers }: PackageWatchOptions) => {
    sync: () => Promise<void>;
    stop: () => void;
};
export {};

import { createFolderChangeWatch } from '../fs/folder-change-watch.js';
import type { FolderWatchTimer } from '../fs/folder-change-watch.js';
import type fs from 'node:fs/promises';
import type nodePath from 'node:path';
export interface ThemeFolderWatchOptions<Timer extends FolderWatchTimer> extends Pick<Parameters<typeof createFolderChangeWatch<Timer>>[0], 'onChange' | 'logger' | 'fsWatch' | 'timers'> {
    fsPromises: Pick<typeof fs, 'readdir' | 'stat'>;
    path: Pick<typeof nodePath, 'join'>;
    themesDir: string;
    pollMs?: number;
}
export declare const createThemeFolderWatch: <Timer extends FolderWatchTimer = ReturnType<typeof setTimeout>>({ fsPromises, path, themesDir, onChange, pollMs, logger, fsWatch, timers }: ThemeFolderWatchOptions<Timer>) => {
    ready: Promise<void>;
    check: () => Promise<void>;
    stop: () => void;
};

import fsPromises from 'node:fs/promises';
import type { TrackedItemsPersistence } from './contracts.js';
export declare function createTrackedItemsPersistence({ dataDir, fs }: {
    dataDir: string;
    fs?: Pick<typeof fsPromises, 'readFile' | 'writeFile' | 'rename'>;
}): TrackedItemsPersistence;

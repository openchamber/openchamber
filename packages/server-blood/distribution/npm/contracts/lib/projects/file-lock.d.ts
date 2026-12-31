import type fsModule from 'node:fs/promises';
import type { PlatformPath } from 'node:path';
export declare const createProjectFileLocks: ({ fsPromises, path }: {
    fsPromises: Pick<typeof fsModule, 'mkdir' | 'open' | 'readFile' | 'stat' | 'unlink'>;
    path: Pick<PlatformPath, 'basename' | 'dirname'>;
}) => {
    withFileWriteLock: <Result>(key: string, filePath: string, mutate: () => Promise<Result>) => Promise<Result>;
};

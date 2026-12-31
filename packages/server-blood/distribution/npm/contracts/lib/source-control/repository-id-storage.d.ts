import fs from 'node:fs/promises';
export declare function resolveRepositoryFilesystemId(commonDirectory: string, { fsImpl }?: {
    fsImpl?: typeof fs | undefined;
}): Promise<string>;

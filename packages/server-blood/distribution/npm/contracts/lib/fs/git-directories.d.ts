import type nodeFsPromises from 'node:fs/promises';
import type nodePath from 'node:path';
type FsPromises = Pick<typeof nodeFsPromises, 'realpath' | 'readdir' | 'stat' | 'readFile'>;
type PathApi = Pick<typeof nodePath, 'join' | 'dirname' | 'resolve' | 'relative' | 'sep'>;
type ReadIgnoredFolders = (repository: string) => Promise<Set<string>>;
export declare const findGitDirectories: ({ rootPath, fsPromises, path, readIgnoredFolders }: {
    rootPath: string;
    fsPromises: FsPromises;
    path: PathApi;
    readIgnoredFolders: ReadIgnoredFolders;
}) => Promise<{
    repositories: string[];
    complete: boolean;
}>;
export {};

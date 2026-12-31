import type nodeFsPromises from 'node:fs/promises';
import type nodePath from 'node:path';
export declare const canonicalDirectoryPath: (directory: string, fsPromises: Pick<typeof nodeFsPromises, 'realpath'>, path: Pick<typeof nodePath, 'resolve' | 'join' | 'dirname' | 'basename'>) => Promise<string>;

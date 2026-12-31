import nodePath from 'node:path';
import type { RequestHandler } from '../shared/http-contracts.js';
export declare const knownFoldersReader: (env: NodeJS.ProcessEnv, readSettings: () => Promise<object>) => () => Promise<string[]>;
export interface ForeignServerOptions {
    path?: Pick<typeof nodePath, 'resolve' | 'sep'>;
    normalizeDirectoryPath: (value: string) => string;
    readKnownFolders: () => Promise<readonly string[]>;
    canonicalFolder?: (folder: string) => Promise<string>;
    isGrantedPath?: (token: string, target: string) => boolean;
}
export declare const createForeignServerRefusal: ({ path, normalizeDirectoryPath, readKnownFolders, canonicalFolder, isGrantedPath, }: ForeignServerOptions) => RequestHandler;

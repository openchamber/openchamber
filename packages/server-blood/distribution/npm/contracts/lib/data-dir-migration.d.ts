import type * as fs from 'node:fs/promises';
import type pathModule from 'node:path';
interface MigrationOptions {
    fsPromises: Pick<typeof fs, 'access' | 'mkdir' | 'cp' | 'rm'>;
    path: Pick<typeof pathModule, 'resolve' | 'join'>;
    dataDir: string;
    legacyRoot: string;
    warn?: (message: string) => void;
    entries?: readonly string[];
}
export declare const migrateLegacyUserDirs: ({ fsPromises, path, dataDir, legacyRoot, warn, entries }: MigrationOptions) => Promise<string[]>;
export declare const ensureChatsDir: ({ fsPromises, chatsDir, warn }: {
    fsPromises: Pick<typeof fs, 'mkdir'>;
    chatsDir: string;
    warn?: (message: string) => void;
}) => Promise<boolean>;
export {};

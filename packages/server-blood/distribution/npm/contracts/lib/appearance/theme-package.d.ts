import type fs from 'node:fs/promises';
import type nodePath from 'node:path';
import type { JsonValue } from '../shared/json-values.js';
import { type ThemeAssetKind } from './theme-assets.js';
export declare const THEME_PACKAGE_MAX_BYTES: number;
export declare class ThemePackageError extends Error {
    code: 'invalid' | 'conflict' | 'locked' | 'changed' | 'size' | 'source' | 'download';
    status: number;
    themeName: string | null;
    constructor(code: ThemePackageError['code'], status: number, themeName?: string | null);
}
interface ListedTheme {
    metadata: {
        id: string;
        name: string;
    };
    background?: unknown;
    fontFiles?: unknown;
}
interface ThemePackageDependencies<Listed extends ListedTheme> {
    fsPromises: Pick<typeof fs, 'lstat' | 'readdir' | 'readFile' | 'mkdir' | 'writeFile' | 'rename' | 'unlink'>;
    path: Pick<typeof nodePath, 'join'>;
    themesDir: string;
    maxThemeJsonBytes: number;
    normalizeThemeJson: (raw: JsonValue) => ListedTheme | null;
    listThemes: () => Promise<Listed[]>;
    readAsset: (name: string | undefined, kind: ThemeAssetKind) => Promise<{
        bytes: Buffer;
    } | null>;
}
export interface ThemePackageConflict {
    id: string;
    name: string;
    locked: boolean;
    revision: string;
}
export declare const createThemePackages: <Listed extends ListedTheme>({ fsPromises, path, themesDir, maxThemeJsonBytes, normalizeThemeJson, listThemes, readAsset }: ThemePackageDependencies<Listed>) => {
    inspect: (bytes: Buffer) => Promise<{
        theme: any;
        digest: string;
        conflict: ThemePackageConflict | null;
    }>;
    install: (bytes: Buffer, { digest, replace }: {
        digest: string;
        replace: {
            id: string;
            revision: string;
        } | null;
    }) => Promise<Listed | null>;
    download: (value: string, fetchImpl?: typeof fetch) => Promise<Buffer<ArrayBuffer>>;
    exportPackage: (id: string) => Promise<{
        bytes: Buffer<ArrayBufferLike>;
        fileName: string;
    } | null>;
    removePackageAssets: (id: string, keep?: ReadonlySet<string>) => Promise<void>;
    serialize: <T>(work: () => Promise<T>) => Promise<T>;
    writeAtomically: (name: string, data: Buffer | string) => Promise<void>;
};
export {};

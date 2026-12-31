import { z } from 'zod';
import { jsonObjectSchema } from '../../vendor/account-core/index.js';
import type fs from 'node:fs/promises';
import type nodePath from 'node:path';
import type { JsonValue } from '../shared/json-values.js';
import type { Request } from '../shared/http-contracts.js';
import { type ThemeFontSlot } from './theme-assets.js';
export interface ThemeRuntimeDependencies {
    fsPromises: Pick<typeof fs, 'stat' | 'lstat' | 'open' | 'readFile' | 'readdir' | 'mkdir' | 'writeFile' | 'link' | 'unlink' | 'rename'>;
    path: Pick<typeof nodePath, 'join'>;
    themesDir: string;
    maxThemeJsonBytes: number;
    logger: Pick<Console, 'warn'>;
}
export type ThemeImportPlan<Result> = {
    result: Result;
    document?: z.output<typeof jsonObjectSchema> | null;
    background?: {
        image: Buffer | null;
        name: string;
    };
};
export interface NormalizedTheme {
    colors?: unknown;
    background?: unknown;
    backgroundImageRevision?: string;
    fontFiles?: unknown;
    fontFileRevisions?: Partial<Record<ThemeFontSlot, string>>;
    metadata: {
        id: string;
        name: string;
        description: string;
        version: string;
        variant: 'light' | 'dark';
        tags: string[];
    };
}
export declare class ThemeImportStorageError extends Error {
    code: string;
    status: number;
    constructor(code: string, status: number);
}
export declare const createThemeRuntime: (dependencies: ThemeRuntimeDependencies) => {
    normalizeThemeJson: (raw: JsonValue) => NormalizedTheme | null;
    readCustomThemesFromDisk: () => Promise<NormalizedTheme[]>;
    readSyncThemes: (imageId?: string) => Promise<Map<string, {
        name: string;
        document: z.output<typeof jsonObjectSchema>;
        imageName: string | undefined;
        image: Buffer | null;
        imageStamp: string | null;
    }>>;
    importTheme: <Result>(id: string, mutate: (current: Awaited<ReturnType<(imageId?: string) => Promise<Map<string, {
        name: string;
        document: z.output<typeof jsonObjectSchema>;
        imageName: string | undefined;
        image: Buffer | null;
        imageStamp: string | null;
    }>>>>) => ThemeImportPlan<Result>) => Promise<Result>;
    subscribeChanges(listener: (user: boolean) => void): () => void;
    readThemeBackgroundImage: (id: string) => Promise<{
        bytes: NonSharedBuffer;
        type: string;
        revision: string;
    } | null>;
    readThemeFont: (id: string, slot: ThemeFontSlot) => Promise<{
        bytes: NonSharedBuffer;
        type: string;
        revision: string;
    } | null>;
    installThemePackage: (bytes: Buffer, options: {
        digest: string;
        replace: {
            id: string;
            revision: string;
        } | null;
    }) => Promise<NormalizedTheme | null>;
    inspectThemePackage: (bytes: Buffer) => Promise<{
        theme: any;
        digest: string;
        conflict: import("./theme-package.js").ThemePackageConflict | null;
    }>;
    downloadThemePackage: (value: string, fetchImpl?: typeof fetch) => Promise<Buffer<ArrayBuffer>>;
    exportThemePackage: (id: string) => Promise<{
        bytes: Buffer<ArrayBufferLike>;
        fileName: string;
    } | null>;
    materializeAuthoringCommands: (instanceDir: string) => Promise<{
        "new-theme": {
            description: string;
            template: string;
        };
    }>;
    saveImportedTheme: (raw: Request['body']) => Promise<{
        colors?: unknown;
        background?: unknown;
        backgroundImageRevision?: string;
        fontFiles?: unknown;
        fontFileRevisions?: Partial<Record<ThemeFontSlot, string>>;
        metadata: {
            name: string;
            description: string;
            version: string;
            variant: 'light' | 'dark';
            tags: string[];
            id: string;
        };
    }>;
    deleteImportedTheme: (id: string | undefined) => Promise<void>;
};

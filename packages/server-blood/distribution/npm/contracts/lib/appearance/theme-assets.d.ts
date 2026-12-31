import type fs from 'node:fs/promises';
import type nodePath from 'node:path';
export type ThemeFontSlot = 'ui' | 'code';
export type ThemeFontFiles = {
    ui?: string | undefined;
    code?: string | undefined;
};
export declare const THEME_FONT_SLOTS: readonly ThemeFontSlot[];
export declare const themeBackgroundImage: (theme: {
    background?: unknown;
}) => string | undefined;
export declare const withThemeBackgroundImage: (theme: {
    background?: unknown;
}, image: string | undefined) => {
    [x: string]: unknown;
} | undefined;
export interface ThemeAssetKind {
    name: RegExp;
    maxBytes: number;
    sniff: (bytes: Buffer) => string | null;
}
export declare const BACKGROUND_IMAGE: ThemeAssetKind;
export declare const FONT_FILE: ThemeAssetKind;
export declare const THEME_ASSET_EXTENSION: RegExp;
type AssetFs = Pick<typeof fs, 'lstat' | 'open'>;
export declare const createThemeAssets: ({ fsPromises, path, themesDir }: {
    fsPromises: AssetFs;
    path: Pick<typeof nodePath, 'join'>;
    themesDir: string;
}) => {
    assetFile: (name: string | undefined, kind: ThemeAssetKind) => Promise<{
        filePath: string;
        revision: string;
    } | null>;
    readAsset: (name: string | undefined, kind: ThemeAssetKind) => Promise<{
        bytes: NonSharedBuffer;
        type: string;
        revision: string;
    } | null>;
    fontFileRevisions: (fontFiles: ThemeFontFiles) => Promise<{
        revisions: Partial<Record<ThemeFontSlot, string>>;
        missing: ThemeFontSlot[];
    }>;
};
export {};

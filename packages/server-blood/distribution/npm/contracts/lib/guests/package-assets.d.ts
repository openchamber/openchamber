import type { GuestIconPack } from '@openchamber/sdk';
export declare const resolveGuestAssetPath: (packageRoot: string, relativePath: string | undefined) => Promise<string | null>;
export declare const guestAssetContentType: (filePath: string) => string | null;
export declare const resolveGuestServedFile: (packageRoot: string, relativePath: string, { hasRuntime }?: {
    hasRuntime?: boolean | undefined;
}) => Promise<{
    filePath: string;
    contentType: string;
} | null>;
export declare const readGuestIconPackManifest: (packageRoot: string, manifestPath: string) => Promise<GuestIconPack | null>;
type IconPackInspection = {
    ok: true;
    packs: GuestIconPack[];
} | {
    ok: false;
    code: 'invalid-manifest';
    reason: string;
};
export declare const inspectGuestIconPacks: (packageRoot: string, paths: string[]) => Promise<IconPackInspection>;
export {};

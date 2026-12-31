import type { PluginSecretVault } from './plugin-secret-vault.js';
import { z } from 'zod';
import type { ExtensionStore } from './persist.js';
import type { GuestPackage, JsonValue } from './contracts.js';
import type { PublicGuest } from './catalog.js';
import type { AddressLookup, GuestGitAccounts, ResolvedAddress } from './clone.js';
type SyncRegistration = {
    id: string;
    update: (store: ExtensionStore, guest: GuestPackage, root: string) => Promise<ExtensionStore | null>;
};
type InstallOptions = {
    openchamberVersion?: string | undefined;
    replace?: boolean;
    folders?: readonly string[] | undefined;
    sync?: SyncRegistration | undefined;
};
type GitInstallOptions = InstallOptions & {
    gitBinary?: string | undefined;
    gitIdentityId?: string | undefined;
    gitAccounts?: GuestGitAccounts | undefined;
    ref?: string | undefined;
    commit?: string | undefined;
};
type InstallFailure = {
    ok: false;
    code: string;
    id?: string;
    reason?: string;
    required?: string;
    capabilities?: string[];
};
type InstallResult = {
    ok: true;
    guest: PublicGuest;
    replaced: boolean;
} | InstallFailure;
declare const installBodySchema: z.ZodObject<{
    path: z.ZodOptional<z.ZodString>;
    url: z.ZodOptional<z.ZodString>;
    gitIdentityId: z.ZodOptional<z.ZodString>;
    replace: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strip>;
export declare const parseInstallRequest: (body: JsonValue | undefined) => {
    path?: string | undefined;
    url?: string | undefined;
    gitIdentityId?: string | undefined;
    replace?: boolean | undefined;
} | null;
declare const requestHttpsPinned: (url: string, target: ResolvedAddress, maxBytes: number) => Promise<{
    status: number;
    location: string | null;
    body: Buffer | null;
}>;
export declare const downloadZip: (url: string, { request, lookup }?: {
    request?: typeof requestHttpsPinned;
    lookup?: AddressLookup;
}) => Promise<Buffer<ArrayBufferLike> | null>;
export declare const installGuestFromZipBuffer: (buffer: Buffer, persistPath: string, { openchamberVersion, replace, folders, sync }?: InstallOptions) => Promise<InstallResult>;
export declare const installGuestFromPath: (rawPath: string, persistPath: string, { openchamberVersion, replace, folders }?: InstallOptions) => Promise<InstallResult>;
export declare const installGuestFromUrl: (rawUrl: string, persistPath: string, { openchamberVersion, replace, gitBinary, gitIdentityId, gitAccounts, folders }?: GitInstallOptions) => Promise<InstallResult>;
export declare const installGuestFromGitSource: (source: string, persistPath: string, { openchamberVersion, replace, gitBinary, ref, commit, gitIdentityId, gitAccounts, folders, sync }?: GitInstallOptions) => Promise<InstallResult>;
export declare const installGuest: (request: z.infer<typeof installBodySchema>, persistPath: string, { openchamberVersion, gitBinary, gitAccounts, folders }?: GitInstallOptions) => Promise<InstallResult>;
export declare const uninstallGuest: (id: string, persistPath: string, { preserveStorageId, pluginSecretVault }?: {
    preserveStorageId?: boolean;
    pluginSecretVault?: PluginSecretVault | undefined;
}) => Promise<InstallFailure | {
    ok: true;
}>;
export {};

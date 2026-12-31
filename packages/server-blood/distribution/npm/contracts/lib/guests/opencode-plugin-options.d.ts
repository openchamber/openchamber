import { type GuestOpenCodePluginOptionsUpdate, type OpenCodePluginOptionsObject } from '@openchamber/sdk';
import type { GuestRecord } from './contracts.js';
import { type PluginSecretBinding, type PluginSecretMarker, type PluginSecretVault } from './plugin-secret-vault.js';
type ProjectedGuestPluginOptions = {
    options: OpenCodePluginOptionsObject;
    secretsSet: string[];
    secretStorage?: 'system' | 'mounted' | 'unavailable' | 'locked' | 'unsupported' | 'starting';
    unreadableSecrets?: string[];
};
type PendingSecretDeletion = {
    guestId: string;
    installationId: string;
    fieldId: string;
    version: string;
};
type SecretFieldVersions = Record<string, string>;
type StoredGuestSecretState = {
    installationId: string;
    fields: SecretFieldVersions;
};
type GuestPluginOptionsStore = {
    guests: Record<string, OpenCodePluginOptionsObject>;
    secrets: Record<string, StoredGuestSecretState>;
    pendingSecretDeletions: PendingSecretDeletion[];
};
export declare const guestPluginOptionsPersistPath: (dataDir: string) => string;
export declare const guestPluginOptionsPersistPathFromExtensions: (extensionsPath: string) => string;
export declare const readGuestPluginOptionsStore: (persistPath: string) => Promise<GuestPluginOptionsStore>;
export type GuestPluginSecretOptions = {
    markers: Record<string, PluginSecretMarker>;
    binding: PluginSecretBinding | null;
};
export declare const readGuestPluginSecretOptions: (guest: Pick<GuestRecord, 'id' | 'opencodePlugin' | 'storageId'>, pluginDirectory: string, persistPath: string, vault?: PluginSecretVault) => Promise<GuestPluginSecretOptions>;
export declare const rememberGuestPluginSecretKeys: (pluginPackage: string, keys: readonly string[]) => void;
export declare const hasGuestPluginSecrets: () => boolean;
export declare const guestPluginSecretKeys: (pluginPackage: string) => ReadonlySet<string> | undefined;
export declare const resolveEffectivePluginOptions: (guest: Pick<GuestRecord, 'opencodePlugin'>, stored: OpenCodePluginOptionsObject | undefined) => OpenCodePluginOptionsObject;
export declare const flushPendingGuestPluginSecretDeletions: (persistPath: string, providedVault?: PluginSecretVault) => Promise<void>;
export declare const readGuestPluginOptions: (guest: Pick<GuestRecord, 'id' | 'opencodePlugin' | 'storageId'>, persistPath: string, providedVault?: PluginSecretVault, includeStorage?: boolean) => Promise<ProjectedGuestPluginOptions>;
export type UpdateGuestPluginOptionsResult = {
    ok: true;
    projected: ProjectedGuestPluginOptions;
} | {
    ok: false;
    error: 'invalid-options' | 'vault-unavailable';
    message: string;
};
export declare const updateGuestPluginOptions: ({ guest, update, persistPath, vault: providedVault, includeStorage, supportsSecrets, }: {
    guest: Pick<GuestRecord, 'id' | 'opencodePlugin' | 'storageId'>;
    update: unknown;
    persistPath: string;
    vault?: PluginSecretVault | undefined;
    includeStorage?: boolean;
    supportsSecrets?: boolean;
}) => Promise<UpdateGuestPluginOptionsResult>;
export declare const forgetGuestPluginOptions: (guestId: string, persistPath: string, providedVault?: PluginSecretVault) => Promise<void>;
export type GuestPluginOptionsSnapshot = ProjectedGuestPluginOptions;
export type GuestPluginOptionsAccess = {
    get: (guest: Pick<GuestRecord, 'id' | 'opencodePlugin' | 'storageId'>) => Promise<GuestPluginOptionsSnapshot>;
    set: (guest: Pick<GuestRecord, 'id' | 'opencodePlugin' | 'storageId'>, update: GuestOpenCodePluginOptionsUpdate) => Promise<(GuestPluginOptionsSnapshot & {
        ok: true;
        applied: boolean;
    }) | {
        ok: false;
        error: 'invalid-options' | 'vault-unavailable';
        message: string;
    }>;
};
export declare const createGuestPluginOptionsAccess: (persistPath: string, refreshManagedConfig: () => Promise<{
    updated: boolean;
}>, onChanged: (guestId: string) => void, options?: {
    vault?: PluginSecretVault | undefined;
    supportsSecrets?: (() => boolean) | undefined;
}) => GuestPluginOptionsAccess;
export {};

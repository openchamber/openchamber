import { createExtensionQuotaProvider } from './extension-quota.js';
import type { GuestRecord } from '../guests/contracts.js';
import type { ExtensionQuotaProvider } from './extension-registry.js';
type AdapterDependencies = Parameters<typeof createExtensionQuotaProvider>[0];
export interface ExtensionQuotaProvidersDependencies {
    listGuests: () => Promise<GuestRecord[]>;
    currentGuest: (guestId: string) => Promise<GuestRecord | null>;
    loadRegistry: () => Promise<{
        attachExtensionQuotaProvider: (provider: ExtensionQuotaProvider) => void;
        detachExtensionQuotaProvider: (id: string | null) => boolean;
    }>;
    persistPath: string;
    proxyServiceRequest?: AdapterDependencies['proxy'];
    readCredentials?: AdapterDependencies['readCredentials'];
    emitChanged: () => void;
    warn?: (...args: unknown[]) => void;
}
export declare function createExtensionQuotaProviders({ listGuests, currentGuest, loadRegistry, persistPath, proxyServiceRequest, readCredentials, emitChanged, warn, }: ExtensionQuotaProvidersDependencies): Readonly<{
    reconcile: () => Promise<void>;
    deactivated: () => Promise<void>;
}>;
export {};

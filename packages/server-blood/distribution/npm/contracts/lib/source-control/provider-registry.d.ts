import { sourceControlProviderDescriptors } from './provider-descriptors.js';
import type { createSettingsRuntime } from '../settings/settings-runtime.js';
import type { AccountEvents, ProviderDescriptor, ProviderId, ProviderImplementation, ProviderMutations } from './provider-contract.js';
import type { BindingTransportAccount } from './binding-service-contracts.js';
import type { createSourceControlAuthStore } from './auth-storage.js';
import type { createExtensionProvider, ExtensionProviderOptions } from './extension-provider.js';
import type { GitHubProviderOptions } from '../github/provider.js';
import type { GitLabProviderOptions } from '../gitlab/provider.js';
import type { GiteaProviderOptions } from '../gitea/provider.js';
import type { GerritProviderOptions } from '../gerrit/provider.js';
import type { ForgejoProviderOptions } from '../forgejo/provider.js';
export type AccountEventPayloads = {
    connected: Parameters<AccountEvents['connected']>[0];
    invalidated: {
        provider: string;
        instance: unknown;
        accountId: unknown;
    };
    removed: Parameters<AccountEvents['removed']>[0];
};
type AccountListener = {
    [Kind in keyof AccountEventPayloads]?: (payload: AccountEventPayloads[Kind]) => void | Promise<void>;
};
type ReadSettings = ReturnType<typeof createSettingsRuntime>['readSettingsFromDisk'];
type AuthStore = ReturnType<typeof createSourceControlAuthStore>;
type ExtensionServices = Pick<ExtensionProviderOptions, 'handles' | 'persistPath' | 'currentGuest' | 'reconcile'>;
export type RegisteredMutationInput = object;
type RegisteredProviderTarget = object;
export interface TransportCredentialRequest {
    instance: string;
    credentialId: string;
    credentialRevision?: number | undefined;
}
export interface RegisteredProvider {
    auth: ProviderImplementation['auth'];
    transport: {
        readCredential(input: TransportCredentialRequest): Promise<BindingTransportAccount | null>;
    };
    resources: ProviderImplementation['resources'];
    mutations?: ProviderMutations<RegisteredMutationInput, RegisteredProviderTarget>;
    classifyFailure(cause: unknown): ReturnType<ReturnType<typeof createExtensionProvider>['classifyFailure']>;
}
export interface ProviderServices {
    readSettings: ReadSettings;
    configRoot: string | undefined;
    fetch?: typeof fetch | undefined;
    descriptor: ProviderDescriptor;
    authStore: AuthStore;
    events: ReturnType<typeof createAccountEvents>;
}
type ProviderLoader = () => Promise<{
    createProvider: (services: ProviderServices) => RegisteredProvider;
}>;
type ProviderLoaders = Readonly<Partial<Record<ProviderId, ProviderLoader>>>;
type RegistrySupplied = 'descriptor' | 'authStore' | 'events';
type SharedServices = Pick<ProviderServices, 'readSettings' | 'configRoot' | 'fetch'>;
type HostOptions<Options> = Options extends unknown ? Omit<Options, RegistrySupplied | keyof SharedServices> & Partial<SharedServices> : never;
export interface BuiltInHostServices {
    readonly github?: HostOptions<GitHubProviderOptions>;
    readonly gitlab?: HostOptions<GitLabProviderOptions>;
    readonly gitea?: HostOptions<GiteaProviderOptions>;
    readonly gerrit?: HostOptions<GerritProviderOptions>;
    readonly forgejo?: HostOptions<ForgejoProviderOptions>;
}
type ProviderHostServices = NonNullable<BuiltInHostServices[keyof BuiltInHostServices]>;
type HostServices = BuiltInHostServices & {
    readonly [id: ProviderId]: ProviderHostServices | undefined;
};
export declare function createAccountEvents(): Readonly<{
    connected: (payload: import("./provider-contract.js").ConnectedAccount & {
        renews: import("./provider-contract.js").AccountIdentity[];
    }) => Promise<void>;
    invalidated: (payload: {
        provider: string;
        instance: unknown;
        accountId: unknown;
    }) => Promise<void>;
    removed: (payload: import("./provider-contract.js").AccountIdentity) => Promise<void>;
    subscribe: (listener: AccountListener) => () => void;
}>;
interface RegistryOptions {
    authStore: AuthStore;
    readSettings?: ReadSettings;
    configRoot?: string;
    fetch?: typeof fetch;
    hostServices?: HostServices;
    descriptors?: typeof sourceControlProviderDescriptors;
    loaders?: ProviderLoaders;
    extensionServices?: ExtensionServices | null;
}
type ExtensionRegistration = Pick<ExtensionProviderOptions, 'descriptor' | 'guest'>;
export declare function createSourceControlProviders({ authStore, readSettings, configRoot, fetch: fetchImpl, hostServices, descriptors, loaders, extensionServices, }: RegistryOptions): Readonly<{
    descriptors: Readonly<{
        get: (id: ProviderId) => ProviderDescriptor | null;
        has: (id: ProviderId) => boolean;
        list: () => readonly ProviderDescriptor[];
        attachExtension: (descriptor: ProviderDescriptor) => void;
        detachExtension: (id: ProviderId) => boolean;
    }>;
    events: Readonly<{
        connected: (payload: import("./provider-contract.js").ConnectedAccount & {
            renews: import("./provider-contract.js").AccountIdentity[];
        }) => Promise<void>;
        invalidated: (payload: {
            provider: string;
            instance: unknown;
            accountId: unknown;
        }) => Promise<void>;
        removed: (payload: import("./provider-contract.js").AccountIdentity) => Promise<void>;
        subscribe: (listener: AccountListener) => () => void;
    }>;
    registerExtension: ({ descriptor, guest }: ExtensionRegistration) => void;
    unregisterExtension: (id: ProviderId) => boolean;
    has: (id: ProviderId) => boolean;
    list: () => readonly ProviderDescriptor[];
    describe: (id: ProviderId) => ProviderDescriptor | null;
    implementation: (id: ProviderId) => Promise<RegisteredProvider | null>;
    confirmedHttpOrigins: () => Promise<string[]>;
    readTransportCredential: ({ provider, instance, credentialId, credentialRevision }: TransportCredentialRequest & {
        provider: ProviderId;
    }) => Promise<BindingTransportAccount | null>;
}>;
export {};

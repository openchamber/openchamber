import type { ProviderDescriptor, ProviderId, PublicProviderDescriptor } from './provider-contract.js';
export declare const builtInDefaultHosts: Readonly<Set<string>>;
export declare function createProviderDescriptors(descriptors?: readonly ProviderDescriptor[]): Readonly<{
    get: (id: ProviderId) => ProviderDescriptor | null;
    has: (id: ProviderId) => boolean;
    list: () => readonly ProviderDescriptor[];
    attachExtension: (descriptor: ProviderDescriptor) => void;
    detachExtension: (id: ProviderId) => boolean;
}>;
export declare const sourceControlProviderDescriptors: Readonly<{
    get: (id: ProviderId) => ProviderDescriptor | null;
    has: (id: ProviderId) => boolean;
    list: () => readonly ProviderDescriptor[];
    attachExtension: (descriptor: ProviderDescriptor) => void;
    detachExtension: (id: ProviderId) => boolean;
}>;
export declare function publicProviderDescriptor(descriptor: ProviderDescriptor, order: number, extension?: NonNullable<PublicProviderDescriptor['extension']>): PublicProviderDescriptor;

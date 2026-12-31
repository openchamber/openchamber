import type { ProviderDescriptor } from './provider-contract.js';
export declare function normalizeSourceControlProviderInstance(provider: string, instance: string, descriptors?: {
    get(id: string): Pick<ProviderDescriptor, 'instance'> | null;
}): string;

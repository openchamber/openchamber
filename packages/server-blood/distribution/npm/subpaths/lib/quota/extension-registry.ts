import { binding } from '../../native.js';
import { isExtensionProviderId } from '../source-control/provider-id.js';
import type * as Registry from '../../../contracts/lib/quota/extension-registry.js';

type Provider = Registry.ExtensionQuotaProvider;
const providers = new Map<string | null, Provider>();
const attach = binding<(map: typeof providers, provider: Provider, validate: typeof isExtensionProviderId) => void>('quota.attach');
const list = binding<(providers: Provider[]) => ReturnType<typeof Registry.listExtensionQuotaProviders>>('quota.list');
export const attachExtensionQuotaProvider = (provider: Provider) => attach(providers, provider, isExtensionProviderId);
export const detachExtensionQuotaProvider = (id: string | null) => providers.delete(id);
export const extensionQuotaProvider = (id: string | null) => providers.get(id) ?? null;
export const extensionQuotaProviderEntries = () => Array.from(providers);
export const listExtensionQuotaProviders = () => list(Array.from(providers.values()));

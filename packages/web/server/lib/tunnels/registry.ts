import type { TunnelProvider } from './contracts.js';

export function createTunnelProviderRegistry(initialProviders: TunnelProvider[]) {
  const providers = new Map(initialProviders.map((provider) => [provider.id, provider]));

  return {
    get: (providerId: string | undefined) => providers.get(providerId?.trim().toLowerCase() ?? '') ?? null,
    listCapabilities: () => Array.from(providers.values(), (provider) => ({ ...provider.capabilities })),
  };
}

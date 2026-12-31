import type { TunnelProvider } from '../../../contracts/lib/tunnels/contracts.js';

export function createTunnelProviderRegistry(initial: TunnelProvider[]) {
  const registry = new Map(initial.map(item => [item.id, item]));
  return {
    get: (name?: string) => registry.get(name?.trim().toLowerCase() ?? '') ?? null,
    listCapabilities: () => [...registry.values()].map(({ capabilities }) => ({ ...capabilities })),
  };
}

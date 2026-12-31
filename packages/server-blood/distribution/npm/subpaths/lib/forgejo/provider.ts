import { createGiteaFamilyProvider, GITEA_EDITIONS } from '../gitea/provider.js';
import { forgejoDescriptor } from './descriptor.js';
import type { ForgejoProviderOptions } from '../../../contracts/lib/forgejo/provider.js';
export type { ForgejoProviderOptions };

export const createProvider = ({ descriptor = forgejoDescriptor, ...options }: ForgejoProviderOptions): ReturnType<typeof createGiteaFamilyProvider> =>
  createGiteaFamilyProvider({ ...options, descriptor, edition: GITEA_EDITIONS.forgejo });

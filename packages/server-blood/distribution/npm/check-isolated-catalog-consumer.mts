import { createHostCatalog, type HostCatalogOptions } from '@openchamber/web/server/lib/spaces/host-catalog.js';
import { createHostProviders, type HostProvidersOptions } from '@openchamber/web/server/lib/spaces/host-providers.js';
import { createModelGrants } from '@openchamber/web/server/lib/spaces/model-grants.js';

export async function list(options: HostCatalogOptions, layers: HostProvidersOptions, directory: string) {
  const hostCatalog = createHostCatalog(options);
  const grants = createModelGrants({ hostCatalog, readHostSecret: () => undefined });
  const models = await grants.listCatalogProviders(directory);
  const providers = await createHostProviders(layers).list(directory);
  const enabled: string[] = providers.filter(provider => provider.supported).map(provider => provider.id);
  return { models, enabled };
}

import { z } from 'zod';
import { binding } from '../../native.js';
import type * as Catalog from '../../../contracts/lib/spaces/host-catalog.js';
export type { CatalogWindowDefinition, HostCatalogOptions } from '../../../contracts/lib/spaces/host-catalog.js';

const text = z.string().min(1);
const optional = z.string().optional().catch(undefined);
const shared = {
  id: text, package: optional,
  settings: z.looseObject({ baseURL: optional }).optional().catch(undefined),
};
const provider = z.looseObject({
  ...shared, name: optional, integrationID: text.optional().catch(undefined),
  headers: z.record(z.string(), z.string()).optional().catch(undefined),
});
const model = z.looseObject({ ...shared, providerID: text });
export const headerOfCatalogPackage = binding<typeof Catalog.headerOfCatalogPackage>('isolated.catalogHeader');
export const catalogWindowOf = binding<typeof Catalog.catalogWindowOf>('isolated.catalogWindow');
export const addressThroughWindow = binding<typeof Catalog.addressThroughWindow>('isolated.windowAddress');
type Definition = NonNullable<Awaited<ReturnType<ReturnType<typeof Catalog.createHostCatalog>['read']>>>;
const definition = binding<(entry: z.infer<typeof provider>, models: z.infer<typeof model>[], window: typeof catalogWindowOf) =>
  Definition>('isolated.catalogDefinition');

export const createHostCatalog: typeof Catalog.createHostCatalog = ({
  readCatalog, readStoredKey = async () => null, hasStoredLogin = async () => false,
}) => {
  async function load(directory: string | null) {
    const raw = await readCatalog(directory);
    const models = raw.models.flatMap(entry => model.safeParse(entry).data ?? []);
    const providers = raw.providers.flatMap(entry => provider.safeParse(entry).data ?? []);
    return { providers, models };
  }
  return {
    readStoredKey, hasStoredLogin,
    async read(id, directory) {
      const { providers, models } = await load(directory);
      const entry = providers.find(row => row.id === id);
      return entry ? definition(entry, models, catalogWindowOf) : null;
    },
    async list(directory) {
      const { providers, models } = await load(directory);
      return Promise.all(providers.map(async entry => {
        const { id, name, integration, window } = definition(entry, models, catalogWindowOf);
        const storedKey = text.safeParse(await readStoredKey(integration).catch(() => null)).success;
        const storedLogin = !storedKey && await hasStoredLogin(integration).catch(() => false);
        return { id, name, supported: window !== null, storedKey, storedLogin };
      }));
    },
  };
};

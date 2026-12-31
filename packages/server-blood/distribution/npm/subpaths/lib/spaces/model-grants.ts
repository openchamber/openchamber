import { binding } from '../../native.js';
import { SpaceError, spaceErrorProperty } from './errors.js';
import type { createModelGrants as Create } from '../../../contracts/lib/spaces/model-grants.js';
import type { SecretSource } from '../../../contracts/lib/spaces/space-records.js';
export type { ModelGrantWindow } from '../../../contracts/lib/spaces/model-grants.js';

type Catalog = Parameters<typeof Create>[0]['hostCatalog'];
type Definition = NonNullable<Awaited<ReturnType<Catalog['read']>>>;
type Make = ReturnType<typeof Create>['modelGrantOf'];
type Result = Awaited<ReturnType<Make>>;
export const isProviderKnownByName = binding<(id: string) => boolean>('isolated.providerKnown');
export const isSecretString = (value: unknown): value is string => typeof value === 'string';
const prepare = binding<(request: Parameters<Make>[0], definition: Definition | null, ctor: typeof SpaceError) =>
  Result['grant']>('isolated.modelGrant');
const finish = binding<(grant: Result['grant'], value: unknown, login: boolean, headers: Definition['headers'] | undefined,
  ctor: typeof SpaceError) => Result>('isolated.modelWindow');

export function createModelGrants<T>({ hostCatalog, readHostSecret }: Parameters<typeof Create<T>>[0]): ReturnType<typeof Create<T>> {
  const secretOf = async (source: SecretSource) => {
    if (source.kind === 'stored') return hostCatalog.readStoredKey(source.integration).catch(() => null);
    return source.kind === 'env' ? readHostSecret(source.name) : null;
  };
  const read = (id: string, repository: string | null) => hostCatalog.read(id, repository).catch(() => null);
  return {
    secretOf,
    async modelGrantOf(asked, repository) {
      let definition = null;
      if (!isProviderKnownByName(asked.provider) || asked.secret.kind === 'stored') {
        try { definition = await hostCatalog.read(asked.provider, repository); }
        catch (error) {
          throw new SpaceError('host_catalog_unreadable',
            `The providers of OpenCode on this computer could not be read: ${spaceErrorProperty(error, 'message') ?? error}`);
        }
      }
      const grant = prepare(asked, definition, SpaceError);
      const value = asked.secret.kind === 'typed' ? asked.secret.value : await secretOf(grant.source);
      const login = grant.source.kind === 'stored' && (!isSecretString(value) || !value) &&
        await hostCatalog.hasStoredLogin(grant.source.integration).catch(() => false);
      return finish(grant, value, login, definition?.headers, SpaceError);
    },
    async catalogHeadersFor(grant, repository) {
      if (isProviderKnownByName(grant.provider)) return null;
      const entry = await read(grant.provider, repository);
      return entry && Object.keys(entry.headers).length ? entry.headers : null;
    },
    async catalogDefinitionsOf(grants, repository) {
      const entries = new Map<string, Pick<Definition, 'baseURL' | 'models'>>();
      for (const grant of grants) {
        if (grant.kind !== 'model' || isProviderKnownByName(grant.provider)) continue;
        const entry = await read(grant.provider, repository);
        if (!entry) throw new SpaceError('host_catalog_unreadable',
          `The provider ${grant.provider} could not be read from OpenCode on this computer, so the space's model configuration was not written.`);
        entries.set(grant.provider, { baseURL: entry.baseURL, models: entry.models });
      }
      return entries;
    },
    async listCatalogProviders(directory) {
      const list = await hostCatalog.list(directory);
      return { providers: await Promise.all(list.map(async provider => {
        if (!isProviderKnownByName(provider.id)) return provider;
        const key = await hostCatalog.readStoredKey(provider.id).catch(() => null);
        return { ...provider, supported: true, storedKey: isSecretString(key) && key !== '', storedLogin: false };
      })) };
    },
  };
}

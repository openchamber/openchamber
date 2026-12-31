import { binding } from '../../native.js';
import { readConfigLayers, type OpenCodeConfigLayer } from '../opencode/config-files.js';
import { isRecord, readSectionEntry, toProviderEntity, type ProviderEntity } from '../opencode/config-v2.js';
import { HOST_NAME } from './hardening.js';
import type * as Host from '../../../contracts/lib/spaces/host-providers.js';
export type { HostProvidersOptions, ProviderPackages } from '../../../contracts/lib/spaces/host-providers.js';

export const headerOfPackage = binding<typeof Host.headerOfPackage>('isolated.packageHeader');
export const headerOfProvider = binding<typeof Host.headerOfProvider>('isolated.providerHeader');
const describe = binding<(url: URL, host: string) => { upstream: string; loopback: boolean } | null>('isolated.providerUrl');
const ids = binding<(layers: OpenCodeConfigLayer[], valid: typeof isRecord, pattern: RegExp) => string[]>('isolated.layerIds');
const key = binding<(stored: string | null, entry: ProviderEntity, environment: NodeJS.ProcessEnv) => string | null>('isolated.providerKey');

function urlOf(value: unknown) {
  let url;
  try { url = new URL(`${value}`); }
  catch { return null; }
  return describe(url, HOST_NAME);
}
export const windowUpstreamOf: typeof Host.windowUpstreamOf = value => urlOf(value)?.upstream ?? null;
export const isLoopbackUrl: typeof Host.isLoopbackUrl = value => urlOf(value)?.loopback ?? false;

function provider(layers: OpenCodeConfigLayer[], id: string) {
  for (const layer of layers) {
    const { value } = readSectionEntry(layer, 'providers', id);
    if (value === undefined) continue;
    const entity = toProviderEntity(value);
    return entity.package ? entity : null;
  }
  return null;
}

export const createHostProviders: typeof Host.createHostProviders = ({
  readLayers = readConfigLayers, readStoredKey = async () => null, hostEnvironment = process.env,
} = {}) => {
  function layers(directory: string | null) {
    const config = readLayers(directory);
    return [config.customConfig, config.projectConfig, config.userOverrideConfig, config.userConfig];
  }
  const fields = (id: string, entry: ProviderEntity) => ({
    id, name: entry.name ?? id, package: entry.package, baseURL: entry.settings?.baseURL ?? null,
  });
  return {
    async read(id, directory) {
      const entry = provider(layers(directory), id);
      if (!entry) return null;
      return { ...fields(id, entry), headers: entry.headers ?? {}, models: entry.models ?? {},
        key: key(await readStoredKey(id), entry, hostEnvironment) };
    },
    async list(directory) {
      const all = layers(directory);
      const results = [];
      for (const id of ids(all, isRecord, /^[A-Za-z0-9._-]{1,64}$/)) {
        const entry = provider(all, id);
        if (!entry) continue;
        const data = fields(id, entry);
        const url = urlOf(data.baseURL);
        const stored = await readStoredKey(id).catch(() => null);
        results.push({ ...data, loopback: url?.loopback ?? false, models: Object.keys(entry.models ?? {}),
          hasKey: key(stored, entry, hostEnvironment) !== null, supported: headerOfProvider(entry) !== null && url !== null });
      }
      return results;
    },
  };
};

import { isEnterpriseMode } from '../enterprise-mode.js';
import { openCodeCredentials } from './auth.js';
import { checkProviderRemoval } from './providers.js';
import { getConfigSourcePaths, readConfigLayer, writeConfig } from './config-files.js';
import { readSectionEntry } from './config-v2.js';
import { isRecord } from '../shared/guards.js';

export async function removeMachineProvider(id: string, directory: string | null, removeConfig: () => boolean,
  configPaths: () => Promise<Set<string | null | undefined>>) {
  if (directory) {
    if (!checkProviderRemoval(id, directory) || !removeConfig()) return { status: 409, error: 'No removable configuration in the selected checkout.' };
    return null;
  }
  const credentials = openCodeCredentials();
  if (!credentials?.remove) return { status: 503, error: 'The credential store is unavailable.' };
  const accounts = (await credentials.list()).filter((entry) => entry.integrationID === id);
  const globalPaths = new Set(getConfigSourcePaths(null));
  for (const file of await configPaths()) {
    if (!file || globalPaths.has(file)) continue;
    const layer = readConfigLayer(file);
    if (layer.error) throw layer.error;
    if (readSectionEntry(layer.config, 'providers', id).key) return { status: 409, error: 'Another checkout uses this provider ID. Its configuration and accounts were kept.' };
  }
  if (!checkProviderRemoval(id, directory)) return { status: 409, error: 'The provider configuration changed before removal.' };
  if (isEnterpriseMode()) return { status: 403, error: 'Provider removal is restricted.' };
  const originals = [...new Set(getConfigSourcePaths(null))].flatMap((file) => {
    if (!file) return [];
    const { config, error } = readConfigLayer(file);
    if (error) throw error;
    return ['providers', 'provider'].flatMap((key) => {
      const group = config[key];
      const entry = isRecord(group) ? group[id] : undefined;
      return entry === undefined ? [] : [{ file, key, entry }];
    });
  });
  if (!removeConfig() || checkProviderRemoval(id, directory)) return { status: 409, error: 'The provider configuration was not fully removed. Its accounts were kept.' };
  try {
    for (const account of accounts) {
      if (isEnterpriseMode()) throw new Error();
      await credentials.remove(account.id);
    }
  } catch {
    for (const { file, key, entry } of originals) {
      const { config, error } = readConfigLayer(file);
      if (error || readSectionEntry(config, 'providers', id).key) continue;
      const group = config[key];
      if (group !== undefined && !isRecord(group)) continue;
      config[key] = { ...group, [id]: entry };
      writeConfig(config, file);
    }
    return { status: 409, error: 'Account cleanup did not finish. Retry Remove to clear the remaining accounts.' };
  }
  return null;
}

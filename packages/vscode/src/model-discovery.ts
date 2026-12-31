export {
  discoverProviderModels
} from '../../host-shared/lib/opencode/model-discovery.js';
import { readConfigLayers, readConfigSources } from './opencodeConfig';
import { readStoredProviderEntry } from './opencode-config-v2';

export const getProviderDiscoveryEndpoint = (providerId: string, directory?: string) => {
  let endpoint: unknown;
  for (const layer of readConfigSources(readConfigLayers(directory), directory)) {
    if (layer.error) return undefined;
    const settings = readStoredProviderEntry([layer.config], providerId)?.settings;
    if (settings && Object.hasOwn(settings, 'baseURL')) endpoint = settings.baseURL;
  }
  return typeof endpoint === 'string' && endpoint.trim() ? endpoint.trim() : undefined;
};

import { z } from 'zod';
import { getProviderAuth, readLaunchEnvironment } from './auth.js';
import { providerDiscoveryOwner } from './provider-discovery-owner.js';
import { discoverProviderModels, type DiscoverProviderModelsOptions } from './model-discovery.js';
import { projectProviderEndpoint } from './project-provider-endpoint.js';
import { isEnterpriseMode } from '../enterprise-mode.js';

const literal = z.string().refine((value) => !/^\s*\{(?:env|file):/i.test(value));
export const machineDiscoveryRequest = z.strictObject({
  baseURL: z.url({ protocol: /^https?$/ }), providerID: z.string().optional(),
  apiKey: literal.optional(), headers: z.record(z.string(), literal).optional(),
  tls: z.null().optional(),
  enrich: z.boolean().optional(), metadataProviderID: z.string().optional(),
});

export async function discoverMachineProviderModels(body: z.infer<typeof machineDiscoveryRequest>, directory: string | null) {
  const options: DiscoverProviderModelsOptions = {};
  const id = body.providerID;
  let confirmedEndpoint: (() => void) | undefined;
  if (id) {
    const owner = providerDiscoveryOwner(id, directory);
    const { url, selectedURL: selected } = owner;
    if (owner.readable && directory && selected === body.baseURL && !url && !Object.keys(body.headers ?? {}).length) {
      const endpoint = await projectProviderEndpoint(directory, id, body.baseURL).catch((error) => {
        if (!body.apiKey) throw error;
        return null;
      });
      if (endpoint && body.apiKey === endpoint.key) confirmedEndpoint = endpoint.confirm;
      else if (endpoint && !body.apiKey && endpoint.matches()) {
        options.storedBaseURL = body.baseURL;
        options.storedApiKey = endpoint.key;
        options.storedKeyIsLiteral = true;
      }
    } else if (!body.apiKey && owner.authorized && url === body.baseURL && !Object.keys(body.headers ?? {}).length) {
      const environment = readLaunchEnvironment() ?? {};
      const inlineKey = owner.inlineKey;
      const configuredKey = inlineKey ?? owner.env.map((name) => environment[name]).find(Boolean);
      const auth = await getProviderAuth(id).catch((error) => {
        if (!configuredKey) throw error;
        return null;
      });
      options.storedBaseURL = url;
      options.storedApiKey = auth?.type === 'api' ? auth.key : configuredKey;
      options.storedKeyIsLiteral = auth?.type === 'api' || !inlineKey;
      options.env = environment;
    }
  }
  if (isEnterpriseMode()) throw Object.assign(new Error('Discovery is disabled by policy.'), { statusCode: 403 });
  const result = await discoverProviderModels(body, options);
  if (!isEnterpriseMode()) confirmedEndpoint?.();
  return result;
}

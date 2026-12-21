import { z } from 'zod';
import { isDeepStrictEqual } from 'node:util';
import { readConfigLayers } from './config-files.js';
import { readSectionEntry, toProviderEntity } from './config-v2.js';

export function providerDiscoveryOwner(id: string, checkout: string | null) {
  const global = readConfigLayers(null);
  const selected = checkout ? readConfigLayers(checkout) : global;
  const entry = (layer: typeof global.userConfig) => toProviderEntity(readSectionEntry(layer, 'providers', id).value);
  const url = entry(global.mergedConfig).settings?.baseURL;
  const effective = entry(selected.mergedConfig);
  const selectedURL = effective.settings?.baseURL;
  const readable = !global.layerErrors.length && !selected.layerErrors.length;
  const authorized = readable && Boolean(url) && url === selectedURL;
  const layers = [global.customConfig, global.userOverrideConfig, global.userConfig].map(entry);
  const keySource = layers.find((layer) => layer.settings && Object.hasOwn(layer.settings, 'apiKey'));
  const envSource = layers.find((layer) => layer.env !== undefined);
  const key = effective.settings?.apiKey;
  const inlineKey = authorized && keySource?.settings?.baseURL === url && keySource?.settings?.apiKey === key
    ? z.string().min(1).safeParse(key).data : undefined;
  const env = authorized && envSource?.settings?.baseURL === url && isDeepStrictEqual(envSource?.env, effective.env) ? effective.env : undefined;
  return { url, selectedURL, readable, authorized, inlineKey, env: env ?? [] };
}

import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { isEnterpriseMode } from '../enterprise-mode.js';
import { getConfigSourcePaths, readConfigLayer, refuseReadOnlyConfig, writeConfig } from './config-files.js';
import { readSectionEntry, toProviderEntity, writeSectionEntry } from './config-v2.js';
import { machineProviderLabels } from './machine-provider-labels.js';
import { createMachineProvider, machineProviderID, machineProviderKey, machineConnectionConfig } from './machine-provider-create.js';
import type { createSkillClientFactory } from './skill-body.js';

export const endpointEdit = z.strictObject({
  providerID: machineProviderID, version: z.string().length(64), key: machineProviderKey,
  baseURL: z.url({ protocol: /^https?$/ }).refine((value) => !/\{(?:env|file):/i.test(value)),
  copyID: machineProviderID.optional(), attempt: z.uuid(),
});
type Client = ReturnType<ReturnType<typeof createSkillClientFactory>>;
const locked = new Set<string>();
export const isMachineEndpointChanging = (providerID: string) => locked.has(providerID);
const modelMetadata = z.object({
  modelID: z.string().optional(), name: z.string().optional(), type: z.string().optional(), family: z.string().optional(),
  releaseDate: z.string().optional(), capabilities: z.json().optional(), compatibility: z.json().optional(),
  limit: z.json().optional(), cost: z.json().optional(), disabled: z.boolean().optional(), package: z.string().optional(),
  variants: z.array(z.object({ id: z.string() })).optional(),
});

export async function machineProviderConfigPaths(client: Client, registeredProjects: string[], checkout: string | null) {
  const projects = await client.project.list({ archived: true });
  const directories = [checkout, ...registeredProjects, ...projects.flatMap((item) => [item.canonical, ...item.sandboxes])];
  return new Set(directories.flatMap((directory) => getConfigSourcePaths(directory)));
}

export async function changeMachineProviderEndpoint(body: z.infer<typeof endpointEdit>, checkout: string | null,
  client: Client, registeredProjects: string[]) {
  if (locked.has(body.providerID)) return 'changed';
  locked.add(body.providerID);
  try {
    const view = machineProviderLabels(body.providerID, checkout);
    if (!view?.writable || body.version !== view.version) return 'changed';
    const paths = await machineProviderConfigPaths(client, registeredProjects, checkout);
    let conflict = false;
    for (const file of paths) {
      if (!file) continue;
      const layer = readConfigLayer(file);
      if (layer.error) throw layer.error;
      if (body.copyID && readSectionEntry(layer.config, 'providers', body.copyID).key) return 'changed';
      if (file === view.path) continue;
      const entry = toProviderEntity(readSectionEntry(layer.config, 'providers', body.providerID).value);
      if (entry.settings?.baseURL || entry.discovery || entry.headers || entry.env || entry.body ||
          entry.canonical || entry.settings && Object.keys(entry.settings).some((key) => key !== 'baseURL') ||
          Object.values(entry.models ?? {}).some((model) => model.settings || model.headers || model.body || model.variants)) conflict = true;
    }
    const layer = readConfigLayer(view.path);
    if (layer.error) throw layer.error;
    const source = readSectionEntry(layer.config, 'providers', body.providerID);
    const original = toProviderEntity(source.value);
    if (!original.settings?.baseURL || !source.key) return 'changed';
    const native = z.object({ models: z.record(z.string(), modelMetadata).optional(), compatibility: z.json().optional() });
    const details = source.legacy ? native.parse(original) : native.parse(source.value);
    const models = Object.fromEntries(view.models.map((model) => {
      return [model.id, { ...details.models?.[model.id], name: model.name }];
    }));
    const config = machineConnectionConfig.parse({ name: view.name, package: original.package ?? 'aisdk:@ai-sdk/openai-compatible',
      settings: { baseURL: body.baseURL }, models, discovery: original.discovery });
    if (conflict && !body.copyID) return 'conflict';
    const activeLayers = await client.config.get();
    const hasOtherDefinition = (id: string) => activeLayers.some((document) => document.type === 'document'
      && document.path !== view.path && Object.hasOwn(document.info.providers ?? {}, id));
    if (isEnterpriseMode()) return 'forbidden';
    if (body.copyID) {
      if (hasOtherDefinition(body.copyID)) return 'changed';
      const created = await createMachineProvider({ config, providerID: body.copyID, key: body.key, scope: 'user',
        hasCredential: true, attempt: body.attempt }, client, checkout);
      return created ? 'saved' : 'changed';
    }
    if (hasOtherDefinition(body.providerID) || !activeLayers.some((entry) => entry.type === 'document'
        && entry.path === view.path && Object.hasOwn(entry.info.providers ?? {}, body.providerID))) return 'conflict';
    const current = await client.provider.get({ providerID: body.providerID });
    if (current.data.integrationID && current.data.integrationID !== body.providerID) return 'conflict';
    const integration = (await client.integration.list()).data.find((item) => item.id === body.providerID);
    if (!integration || integration.methods.some((method) => method.type !== 'key')) return 'conflict';
    const credentials = integration.connections.filter((account) => account.type === 'credential');
    if (integration.connections.length !== credentials.length) return 'conflict';
    refuseReadOnlyConfig(view.path);
    if (machineProviderLabels(body.providerID, checkout)?.version !== body.version) return 'changed';
    try {
      for (const account of credentials) {
        if (isEnterpriseMode()) return 'forbidden';
        await client.credential.remove({ credentialID: account.id });
      }
      if (isEnterpriseMode()) return 'forbidden';
      const latest = readConfigLayer(view.path);
      if (latest.error || machineProviderLabels(body.providerID, checkout)?.version !== body.version) {
        return credentials.length ? 'interrupted' : 'changed';
      }
      writeSectionEntry(latest.config, 'providers', body.providerID, { ...config, compatibility: details.compatibility });
      writeConfig(latest.config, view.path);
    } catch {
      return credentials.length ? 'interrupted' : 'changed';
    }
    const deadline = Date.now() + 15_000;
    try {
      do {
        const provider = await client.provider.get({ providerID: body.providerID });
        if (provider.data.settings?.baseURL === body.baseURL) {
          if (isEnterpriseMode()) return 'forbidden';
          await client.integration.connect.key({ integrationID: body.providerID, key: body.key });
          return 'saved';
        }
        await delay(200);
      } while (Date.now() < deadline);
    } catch {
      return 'disconnected';
    }
    return 'disconnected';
  } finally {
    locked.delete(body.providerID);
  }
}

import { z } from 'zod';
import { isDeepStrictEqual } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { getConfigForPath, readConfigLayers, throwIfLayerError, writeConfig } from './config-files.js';
import { deleteSectionEntry, readSectionEntry } from './config-v2.js';
import { providerDiscoverySchema } from './provider-discovery-schema.js';
import { getProviderAuth } from './auth.js';
import { ENTERPRISE_MODE_ERROR, isEnterpriseMode } from '../enterprise-mode.js';
import { upsertProviderConfig } from './providers.js';
import { creationDigest, providerCreationReceipt } from './provider-creation-receipt.js';
import type { createSkillClientFactory } from './skill-body.js';

const text = z.string().refine((value) => !/\{(?:env|file):/i.test(value));
export const machineProviderID = z.string().regex(/^[a-z0-9][a-z0-9_-]*$/).refine((value) => !['constructor', 'prototype', '__proto__'].includes(value));
export const machineProviderKey = text.pipe(z.string().min(1));
export const machineConnectionConfig = z.strictObject({
    discovery: providerDiscoverySchema.optional(),
    name: text, package: text, canonical: z.null().optional(),
    settings: z.strictObject({ baseURL: z.url({ protocol: /^https?$/ }), tls: z.null().optional() }),
    models: z.record(z.string(), z.record(z.string(), z.json())), headers: z.record(text, text).optional(),
  }).refine((config) => !/\{(?:env|file):/i.test(JSON.stringify(config)));
export const machineProviderCreate = z.strictObject({
  providerID: machineProviderID, attempt: z.uuid(), scope: z.literal('user'), hasCredential: z.literal(true),
  key: machineProviderKey, config: machineConnectionConfig,
});

const active = new Set<string>();
type CreationRequest = z.infer<typeof machineProviderCreate>;
type Client = ReturnType<ReturnType<typeof createSkillClientFactory>>;

export async function createMachineProvider(body: CreationRequest, client: Client, checkout: string | null) {
  if (active.has(body.providerID)) return false;
  active.add(body.providerID);
  try {
    return await persistMachineProvider(body, client, checkout);
  } finally {
    active.delete(body.providerID);
  }
}

async function persistMachineProvider(body: CreationRequest, client: Client, checkout: string | null) {
  const id = body.providerID;
  const [integrations, auth] = await Promise.all([client.integration.list(), getProviderAuth(id)]);
  const layers = readConfigLayers(checkout);
  for (const path of Object.values(layers.paths)) throwIfLayerError(layers, path);
  const receipt = providerCreationReceipt(id);
  if (receipt.retired(body.attempt)) throw new RemovedProviderCreation();
  const pending = receipt.read();
  const request = creationDigest(JSON.stringify({ config: body.config, checkout }));
  const stored = readSectionEntry(layers.mergedConfig, 'providers', id).value;
  const resuming = pending?.attempt === body.attempt && pending.request === request && stored && creationDigest(JSON.stringify(stored)) === pending.entry;
  if (resuming && auth?.type === 'api' && auth.key === body.key) return true;
  if (pending?.attempt === body.attempt && stored === undefined && !auth && !integrations.data.some((entry) => entry.id === id)) {
    throw new RemovedProviderCreation();
  }
  if (pending?.completed && pending.attempt === body.attempt) return false;
  if (auth || (!resuming && (stored !== undefined || integrations.data.some((entry) => entry.id === id)))) return false;
  const requireWrite = () => {
    if (isEnterpriseMode()) throw new Error(ENTERPRISE_MODE_ERROR);
  };
  requireWrite();
  const created = upsertProviderConfig(id, body.config, null, 'user', { hasStoredAuth: true },
    (entry) => receipt.save(body.attempt, request, entry));
  const deadline = Date.now() + 30_000;
  try {
    for (;;) {
      try {
        requireWrite();
        await client.integration.connect.key({ integrationID: id, key: body.key });
        break;
      } catch (error) {
        if (!(error instanceof Error) || !/integration not found/i.test(error.message) || Date.now() >= deadline) throw error;
        await delay(500);
      }
    }
  } catch (error) {
    const saved = await getProviderAuth(id);
    if (saved?.type === 'api' && saved.key === body.key) {
      receipt.save(body.attempt, request, created.config, true);
      return true;
    }
    const latest = readConfigLayers(null);
    throwIfLayerError(latest, created.path);
    const file = getConfigForPath(latest, created.path);
    if (!saved && isDeepStrictEqual(readSectionEntry(file, 'providers', id).value, created.config)) {
      deleteSectionEntry(file, 'providers', id);
      writeConfig(file, created.path);
      receipt.clear();
      throw new RolledBackProviderCreation('The provider configuration was rolled back.', { cause: error });
    }
    throw error;
  }
  receipt.save(body.attempt, request, created.config, true);
  return true;
}

export class RemovedProviderCreation extends Error {}
export class RolledBackProviderCreation extends Error {}

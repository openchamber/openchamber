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
import { binding } from "../../native.js";
import type * as API from "../../../contracts/lib/opencode/machine-provider-create.js";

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
export class RemovedProviderCreation extends Error {}
export class RolledBackProviderCreation extends Error {}
const services = {
  isDeepStrictEqual, delay, getConfigForPath, readConfigLayers, throwIfLayerError, writeConfig,
  deleteSectionEntry, readSectionEntry, getProviderAuth, ENTERPRISE_MODE_ERROR, isEnterpriseMode,
  upsertProviderConfig, creationDigest, providerCreationReceipt, RemovedProviderCreation, RolledBackProviderCreation,
  retryable: (error: unknown) => error instanceof Error && /integration not found/i.test(error.message),
};
const create = binding<(runtime: typeof services, ...args: Parameters<typeof API.createMachineProvider>) => Promise<boolean>>('models.create');
export const createMachineProvider: typeof API.createMachineProvider = async (body, client, checkout) => {
  if (active.has(body.providerID)) return false;
  active.add(body.providerID);
  try { return await create(services, body, client, checkout); }
  finally { active.delete(body.providerID); }
};

import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { isEnterpriseMode } from '../enterprise-mode.js';
import { getConfigSourcePaths, readConfigLayer, refuseReadOnlyConfig, writeConfig } from './config-files.js';
import { readSectionEntry, toProviderEntity, writeSectionEntry } from './config-v2.js';
import { machineProviderLabels } from './machine-provider-labels.js';
import { createMachineProvider, machineProviderID, machineProviderKey, machineConnectionConfig } from './machine-provider-create.js';
import { binding } from "../../native.js";
import type * as API from "../../../contracts/lib/opencode/machine-provider-endpoint.js";

export const endpointEdit = z.strictObject({
  providerID: machineProviderID, version: z.string().length(64), key: machineProviderKey,
  baseURL: z.url({ protocol: /^https?$/ }).refine((value) => !/\{(?:env|file):/i.test(value)),
  copyID: machineProviderID.optional(), attempt: z.uuid(),
});
const locked = new Set<string>();
export const isMachineEndpointChanging = (providerID: string) => locked.has(providerID);
const modelMetadata = z.object({
  modelID: z.string().optional(), name: z.string().optional(), type: z.string().optional(), family: z.string().optional(),
  releaseDate: z.string().optional(), capabilities: z.json().optional(), compatibility: z.json().optional(),
  limit: z.json().optional(), cost: z.json().optional(), disabled: z.boolean().optional(), package: z.string().optional(),
  variants: z.array(z.object({ id: z.string() })).optional(),
});
const details = z.object({ models: z.record(z.string(), modelMetadata).optional(), compatibility: z.json().optional() });
const paths = binding<(projects: unknown, registered: string[], checkout: string | null, sources: typeof getConfigSourcePaths) => Set<string | null>>('models.paths');
export const machineProviderConfigPaths: typeof API.machineProviderConfigPaths = async (client, registered, checkout) =>
  paths(await client.project.list({ archived: true }), registered, checkout, getConfigSourcePaths);
const services = {
  isEnterpriseMode, readConfigLayer, refuseReadOnlyConfig, writeConfig, readSectionEntry, toProviderEntity,
  writeSectionEntry, machineProviderLabels, createMachineProvider, machineConnectionConfig, details, delay, machineProviderConfigPaths,
};
const change = binding<(runtime: typeof services, ...args: Parameters<typeof API.changeMachineProviderEndpoint>) => ReturnType<typeof API.changeMachineProviderEndpoint>>('models.endpoint');
export const changeMachineProviderEndpoint: typeof API.changeMachineProviderEndpoint = async (body, checkout, client, projects) => {
  if (locked.has(body.providerID)) return 'changed';
  locked.add(body.providerID);
  try { return await change(services, body, checkout, client, projects); }
  finally { locked.delete(body.providerID); }
};

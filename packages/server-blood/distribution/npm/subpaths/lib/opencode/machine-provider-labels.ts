import { createHmac, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { getConfigSourcePaths, getProjectConfigCandidates, readConfigLayer, writeConfig } from './config-files.js';
import { readSectionEntry, toProviderEntity } from './config-v2.js';
import { binding } from "../../native.js";
import type * as API from "../../../contracts/lib/opencode/machine-provider-labels.js";
import { machineModelFields, patchMachineModelFields, projectMachineModelFields } from './machine-model-fields.js';

const label = z.string().trim().min(1).max(512).refine((value) => !/\{(?:env|file):/i.test(value));
const model = z.strictObject({ id: z.string().min(1), name: label });
const addedModel = model.extend({ id: z.string().trim().min(1).max(512).refine((id) => !/[{}\p{Cc}]/u.test(id) && !['__proto__', 'constructor', 'prototype'].includes(id)) });
const versionKey = randomBytes(32);
const limit = z.number().int().positive().safe();
export const providerLabelEdit = z.strictObject({
  providerID: z.string().regex(/^[a-z0-9][\w:.-]*$/i), version: z.string().length(64), name: label.optional(), models: z.array(model),
  add: z.array(addedModel).optional(), remove: z.array(z.string().min(1)).optional(),
  limits: z.array(z.strictObject({ id: z.string(), context: limit.nullable().optional(), output: limit.nullable().optional() })).optional(),
  metadata: z.array(z.strictObject({ id: z.string(), fields: machineModelFields })).optional(),
  header: z.strictObject({
    name: z.string().regex(/^[A-Za-z0-9-]+$/).refine((name) => !/^(host|connection|transfer-encoding|content-length|proxy-.*|forwarded|x-forwarded-.*|constructor|prototype)$/i.test(name)),
    value: z.string().min(1).max(16384).refine((value) => !/[\p{Cc}]|\{(?:file|env):/iu.test(value)),
  }).optional(),
});

const services = {
  getConfigSourcePaths, getProjectConfigCandidates, readConfigLayer, writeConfig,
  readSectionEntry, toProviderEntity, patchMachineModelFields, projectMachineModelFields, limit,
  version: <T>(sources: T) => createHmac('sha256', versionKey).update(JSON.stringify(sources)).digest('hex'),
};
const labels = binding<(runtime: typeof services, ...args: Parameters<typeof API.machineProviderLabels>) => ReturnType<typeof API.machineProviderLabels>>('models.labels');
export const machineProviderLabels: typeof API.machineProviderLabels = (id, checkout, edit) => labels(services, id, checkout, edit);

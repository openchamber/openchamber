import { createHmac, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { getConfigSourcePaths, getProjectConfigCandidates, readConfigLayer, writeConfig } from './config-files.js';
import { readSectionEntry, toProviderEntity } from './config-v2.js';
import { isRecord } from '../shared/guards.js';
import { machineModelFields, patchMachineModelFields, projectMachineModelFields } from './machine-model-fields.js';

const label = z.string().trim().min(1).max(512).refine((value) => !/\{(?:env|file):/i.test(value));
const model = z.strictObject({ id: z.string().min(1), name: label });
const addedModel = model.extend({ id: z.string().trim().min(1).max(512).refine((id) => !/[{}\p{Cc}]/u.test(id) && !['__proto__', 'constructor', 'prototype'].includes(id)) });
const versionKey = randomBytes(32);
const limit = z.number().int().positive().safe();
const limits = z.strictObject({ context: limit.optional(), output: limit.optional() });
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

export function machineProviderLabels(id: string, checkout: string | null, edit?: z.infer<typeof providerLabelEdit>) {
  let name = id;
  const names = new Map<string, string>();
  const disabled = new Set<string>();
  const modelLimits = new Map<string, z.infer<typeof limits>>();
  const sources = getConfigSourcePaths(checkout).flatMap((path) => {
    if (!path) return [];
    const { config, error } = readConfigLayer(path);
    if (error) return [];
    const { key, legacy } = readSectionEntry(config, 'providers', id);
    const section = key && config[key];
    if (!isRecord(section) || !Object.hasOwn(section, id)) return [];
    const provider = section[id];
    if (!isRecord(provider)) return [];
    if (Object.hasOwn(provider, 'name')) name = z.string().safeParse(provider.name).data || id;
    if (isRecord(provider.models)) {
      for (const [mid, value] of Object.entries(provider.models)) {
        if (isRecord(value)) {
          if (isRecord(value.limit)) {
            const current = { ...modelLimits.get(mid) };
            for (const field of ['context', 'output'] as const) {
              if (Object.hasOwn(value.limit, field)) current[field] = limit.safeParse(value.limit[field]).data;
            }
            modelLimits.set(mid, current);
          }
          const off = legacy ? (value.status === 'deprecated' ? true : undefined) : value.disabled;
          if (off === true) disabled.add(mid);
          if (off === false) disabled.delete(mid);
        }
        if (!names.has(mid) || (isRecord(value) && Object.hasOwn(value, 'name'))) {
          names.set(mid, (isRecord(value) && z.string().safeParse(value.name).data) || mid);
        }
      }
    }
    return [{ path, config, provider, legacy }];
  });
  const source = sources.at(-1);
  if (!source) return null;
  const writable = !checkout || getProjectConfigCandidates(checkout).includes(source.path);
  const metadata = source.legacy ? undefined : Object.fromEntries(Object.entries(isRecord(source.provider.models) ? source.provider.models : {})
    .flatMap(([key, value]) => isRecord(value) ? [[key, projectMachineModelFields(value)]] : []));
  const inheritedIds = new Set(sources.slice(0, -1).flatMap(({ provider }) => isRecord(provider.models) ? Object.keys(provider.models) : []));
  const labels = Array.from(names, ([id, name]) => ({ id, name, removable: !inheritedIds.has(id) && !disabled.has(id), enabled: !disabled.has(id) }));
  const version = createHmac('sha256', versionKey).update(JSON.stringify([id, sources.map(({ path, provider }) => [path, provider])])).digest('hex');
  if (edit) {
    if (!writable) return null;
    if (edit.header && source.legacy) return null;
    if (version !== edit.version || !edit.models.every((item) => names.has(item.id))) return null;
    const add = edit.add ?? [];
    const remove = edit.remove ?? [];
    const touched = [...edit.models, ...add].map((row) => row.id).concat(remove);
    if (remove.length && names.size - disabled.size - remove.length + add.length < 1) return null;
    if (new Set(touched).size !== touched.length || add.some((row) => names.has(row.id)) || remove.some((id) => disabled.has(id) || inheritedIds.has(id) || !names.has(id))) return null;
    const changes = edit.limits ?? [];
    if (changes.some(({ id }) => !names.has(id) || remove.includes(id))) return null;
    const details = edit.metadata ?? [];
    if (details.some(({ id }) => !metadata || !Object.hasOwn(metadata, id) || remove.includes(id))) return null;
    if (touched.length || changes.length || details.length) {
      const models = isRecord(source.provider.models) ? source.provider.models : {};
      const entries = new Map(Object.entries(models));
      for (const item of edit.models) {
        const current = entries.get(item.id);
        if (current !== undefined && !isRecord(current)) return null;
        entries.set(item.id, { ...current, name: item.name });
      }
      for (const item of add) entries.set(item.id, { name: item.name });
      for (const id of remove) entries.delete(id);
      const layers = sources.map(({ provider }) => toProviderEntity(provider));
      const providerPackage = layers.findLast((layer) => layer.package)?.package;
      const inheritedLayers = layers.slice(0, -1);
      for (const item of details) {
        const row = entries.get(item.id);
        const inheritsModelPackage = inheritedLayers.some((layer) => layer.models?.[item.id]?.package);
        if (!isRecord(row) || !patchMachineModelFields(row, item.fields, inheritsModelPackage ? undefined : providerPackage)) return null;
      }
      for (const change of changes) {
        const value = entries.get(change.id);
        if (value !== undefined && !isRecord(value)) return null;
        if (value?.limit !== undefined && !isRecord(value.limit)) return null;
        const next = { ...value?.limit };
        for (const field of ['context', 'output'] as const) {
          if (change[field] === null) {
            if (sources.slice(0, -1).some(({ provider }) => {
              const row = isRecord(provider.models) ? provider.models[change.id] : null;
              return isRecord(row) && isRecord(row.limit) && row.limit[field] !== undefined;
            })) return null;
            delete next[field];
          }
          else if (change[field] !== undefined) next[field] = change[field];
        }
        entries.set(change.id, { ...value, limit: next });
      }
      source.provider.models = Object.fromEntries(entries);
    }
    if (edit.name !== undefined) source.provider.name = edit.name;
    if (edit.header) {
      const stored = source.provider.headers;
      if (stored !== undefined && !isRecord(stored)) return null;
      const key = edit.header.name.toLowerCase();
      const headers = Object.entries(stored ?? {}).filter(([name]) => name.toLowerCase() !== key);
      source.provider.headers = Object.fromEntries([...headers, [edit.header.name, edit.header.value]]);
    }
    if (edit.name !== undefined || touched.length || changes.length || details.length || edit.header) writeConfig(source.config, source.path);
  }
  return { name, models: labels, version, metadata, limits: Object.fromEntries(modelLimits), path: source.path, writable,
    supportsEndpoint: writable && Boolean(toProviderEntity(source.provider).settings?.baseURL), supportsHeader: writable && !source.legacy };
}

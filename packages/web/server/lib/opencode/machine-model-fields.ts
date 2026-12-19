import { z } from 'zod';
import { isRecord, isString } from '../shared/guards.js';
import type { JsonObject } from '../shared/json-values.js';
import { OPENAI_COMPATIBLE_IMAGE_PACKAGE, isOpenAIImageProviderPackage } from './providers.js';

const amount = z.number().finite().nonnegative();
const modalities = z.array(z.enum(['text', 'image', 'audio', 'video', 'pdf']));
const fieldTypes = {
  type: z.enum(['chat', 'image']).optional(),
  tools: z.boolean().optional(), input: modalities.optional(), output: modalities.optional(),
  inputPrice: amount.nullish(), outputPrice: amount.nullish(), cacheRead: amount.nullish(), cacheWrite: amount.nullish(),
  variants: z.array(z.string().regex(/^[\w.-]{1,128}$/)).optional(),
};
export const machineModelFields = z.strictObject(fieldTypes);
type Fields = z.infer<typeof machineModelFields>;

export function projectMachineModelFields(row: JsonObject): Fields {
  const caps = isRecord(row.capabilities) ? row.capabilities : {};
  const base = Array.isArray(row.cost) ? row.cost.find((v) => isRecord(v) && !v.tier) : row.cost;
  const cost = isRecord(base) && !base.tier ? base : {};
  const cache = isRecord(cost.cache) ? cost.cache : {};
  const fields = { type: row.type, tools: caps.tools, input: caps.input, output: caps.output, inputPrice: cost.input,
    outputPrice: cost.output, cacheRead: cache.read, cacheWrite: cache.write,
    variants: Array.isArray(row.variants) ? row.variants.map((v) => isRecord(v) ? v.id : undefined) : undefined };
  return Object.fromEntries(machineModelFields.keyof().options.flatMap((key) => {
    const parsed = fieldTypes[key].safeParse(fields[key]);
    return parsed.success && parsed.data !== undefined ? [[key, parsed.data]] : [];
  }));
}

export function patchMachineModelFields(row: JsonObject, fields: Fields, providerPackage?: string) {
  if (fields.type !== undefined) {
    row.type = fields.type;
    if (fields.type === 'image' && row.package === undefined && isOpenAIImageProviderPackage(providerPackage)) row.package = OPENAI_COMPATIBLE_IMAGE_PACKAGE;
    else if (fields.type !== 'image' && row.package === OPENAI_COMPATIBLE_IMAGE_PACKAGE) delete row.package;
  }
  if (fields.tools !== undefined || fields.input || fields.output) {
    if (row.capabilities !== undefined && !isRecord(row.capabilities)) return false;
    const caps = { ...row.capabilities };
    for (const key of ['tools', 'input', 'output'] as const) if (fields[key] !== undefined) caps[key] = fields[key];
    row.capabilities = caps;
  }
  if ([fields.inputPrice, fields.outputPrice, fields.cacheRead, fields.cacheWrite].some((v) => v !== undefined)) {
    const prices = Array.isArray(row.cost) ? row.cost : row.cost ? [row.cost] : [];
    const parsed = prices.flatMap((entry) => isRecord(entry) ? [entry] : []);
    if (parsed.length !== prices.length) return false;
    const bases = parsed.filter((p) => !p.tier);
    if (bases.length > 1) return false;
    const cost = { ...bases[0] };
    if (fields.inputPrice === null) delete cost.input;
    else if (fields.inputPrice !== undefined) cost.input = fields.inputPrice;
    if (fields.outputPrice === null) delete cost.output;
    else if (fields.outputPrice !== undefined) cost.output = fields.outputPrice;
    if (fields.cacheRead !== undefined || fields.cacheWrite !== undefined) {
      if (cost.cache !== undefined && !isRecord(cost.cache)) return false;
      const cache = { ...cost.cache };
      if (fields.cacheRead === null) delete cache.read;
      else if (fields.cacheRead !== undefined) cache.read = fields.cacheRead;
      if (fields.cacheWrite === null) delete cache.write;
      else if (fields.cacheWrite !== undefined) cache.write = fields.cacheWrite;
      if (Object.keys(cache).length) cost.cache = cache;
      else delete cost.cache;
    }
    const tiers = parsed.filter((p) => p.tier);
    if (!Object.keys(cost).length) row.cost = tiers.length ? tiers : null;
    else {
      if (!amount.safeParse(cost.input).success || !amount.safeParse(cost.output).success) return false;
      row.cost = Array.isArray(row.cost) || tiers.length ? [cost, ...tiers] : cost;
    }
  }
  if (fields.variants) {
    if (row.variants !== undefined && !Array.isArray(row.variants)) return false;
    const saved = row.variants ?? [];
    if (!saved.every((item) => isRecord(item) && isString(item.id))) return false;
    if (new Set(fields.variants).size !== fields.variants.length) return false;
    row.variants = fields.variants.map((id) => saved.find((item) => isRecord(item) && item.id === id) ?? { id });
  }
  return true;
}

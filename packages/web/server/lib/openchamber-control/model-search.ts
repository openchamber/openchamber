import { readLocationCatalog } from '../opencode/location-plugins.js';
import { asNonEmptyString } from '../shared/guards.js';
import type { ModelInfo } from '@opencode/client';
import type { ControlClient } from './opencode-client.js';
import type { ControlInput } from './contracts.js';
import { z } from 'zod';

interface ModelSettings {
  favoriteModels?: unknown;
  recentModels?: unknown;
  hiddenModels?: unknown;
}

const PREFERENCE_BY_RANK = new Map([[2, 'favorite'], [1, 'recent']]);
const modelRef = z.object({ providerID: z.string().min(1), modelID: z.string().min(1) });
const modelRefs = z.array(modelRef.nullable().catch(null)).catch([]).transform((refs) => refs.filter((ref) => ref !== null));

export const modelPreferences = (settings: (ModelSettings & { defaultModel?: unknown; defaultVariant?: unknown; defaultAgent?: unknown }) | null) => ({
  defaultModel: asNonEmptyString(settings?.defaultModel),
  defaultVariant: asNonEmptyString(settings?.defaultVariant),
  defaultAgent: asNonEmptyString(settings?.defaultAgent),
  favoriteModels: modelRefs.parse(settings?.favoriteModels),
  recentModels: modelRefs.parse(settings?.recentModels),
});
const isSafeInteger = (value: unknown): value is number => Number.isSafeInteger(value);

export const createModelSearch = ({ getClient, readSettings }: {
  getClient: (directory: string) => Promise<ControlClient>;
  readSettings: () => Promise<ModelSettings | null>;
}) => async (input: ControlInput, contextDirectory: ControlInput['directory']) => {
  const client = await getClient(asNonEmptyString(input.directory) || asNonEmptyString(contextDirectory) || '');
  const [settings, [catalog, providerList]] = await Promise.all([
    readSettings(),
    readLocationCatalog(client),
  ]);
  const providerNames = new Map(providerList.data.map((provider) => [provider.id, provider.name]));
  const refKey = (ref: ModelSettings['recentModels']) => {
    const fields: { providerID?: unknown; modelID?: unknown } | undefined = ref == null ? undefined : Object(ref);
    return `${fields?.providerID}/${fields?.modelID}`;
  };
  const modelKey = (model: ModelInfo) => `${model.providerID}/${model.id}`;
  const refs = (value: ModelSettings['hiddenModels']) => new Set((Array.isArray(value) ? value : []).map(refKey));
  const hidden = refs(settings?.hiddenModels);
  const rank = new Map([
    ...[...refs(settings?.recentModels)].map((key) => [key, 1] as const),
    ...[...refs(settings?.favoriteModels)].map((key) => [key, 2] as const),
  ]);
  const provider = asNonEmptyString(input.provider)?.toLowerCase();
  const terms = (asNonEmptyString(input.query) ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const candidates = catalog.data
    .filter((model) => !hidden.has(modelKey(model)))
    .filter((model) => !provider
      || model.providerID.toLowerCase() === provider
      || providerNames.get(model.providerID)?.toLowerCase() === provider)
    .filter((model) => {
      const text = `${modelKey(model)} ${model.name}`.toLowerCase();
      return terms.every((term) => text.includes(term));
    });
  const familyOf = (model: ModelInfo) => `${model.providerID}/${model.family}`;
  const newestOfFamily = new Map<string, number>();
  for (const model of candidates) {
    if (!model.family || rank.has(modelKey(model))) continue;
    newestOfFamily.set(familyOf(model), Math.max(newestOfFamily.get(familyOf(model)) ?? 0, model.time.released));
  }
  const matching = candidates
    .toSorted((left, right) => (rank.get(modelKey(right)) ?? 0) - (rank.get(modelKey(left)) ?? 0)
      || left.providerID.localeCompare(right.providerID)
      || right.time.released - left.time.released)
    .filter((model) => input.all === true || !model.family || rank.has(modelKey(model))
      || model.time.released >= Number(newestOfFamily.get(familyOf(model))));
  const offset = isSafeInteger(input.offset) && input.offset > 0 ? input.offset : 0;
  const limit = isSafeInteger(input.limit) && input.limit > 0 ? Math.min(input.limit, 100) : 10;
  const page = matching.slice(offset, offset + limit);
  return {
    models: page.map((model) => ({
      id: modelKey(model),
      name: model.name,
      provider: providerNames.get(model.providerID) ?? model.providerID,
      preference: PREFERENCE_BY_RANK.get(rank.get(modelKey(model)) ?? 0),
      released: model.time.released,
      variants: model.variants.map((variant) => variant.id),
      cost: model.cost,
      status: model.status,
    })),
    total: matching.length,
    next: offset + limit < matching.length ? offset + limit : null,
  };
};

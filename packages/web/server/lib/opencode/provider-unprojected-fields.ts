import { isRecord } from '../shared/guards.js';
import type { ProviderEntity, SectionLookup } from './config-v2-contracts.js';

const PROJECTED_PROVIDER_KEYS = new Set([
  'canonical', 'name', 'package', 'npm', 'env', 'settings', 'options', 'api', 'headers', 'body', 'models',
  'id', 'whitelist', 'blacklist',
]);
const PROJECTED_MODEL_KEYS = new Set([
  'modelID', 'id', 'name', 'type', 'family', 'compatibility', 'interleaved', 'package', 'provider', 'settings', 'options',
  'headers', 'body', 'capabilities', 'modalities', 'tool_call', 'variants', 'cost', 'limit', 'disabled', 'status',
  'release_date', 'attachment', 'reasoning', 'temperature', 'experimental',
]);
const PROJECTED_CAPABILITY_KEYS = new Set(['tools', 'input', 'output']);

type StoredFields = Record<string, SectionLookup['value']>;

const storedFieldsOf = (value: SectionLookup['value']): StoredFields => (isRecord(value) ? value : {});

const unprojectedFieldsOf = (stored: StoredFields, projected: ReadonlySet<string>): StoredFields =>
  Object.fromEntries(Object.entries(stored).filter(([key]) => !projected.has(key)));

export function withUnprojectedProviderFields(stored: Pick<SectionLookup, 'value' | 'legacy'>, entity: ProviderEntity): ProviderEntity {
  if (stored.legacy) return entity;
  const provider = storedFieldsOf(stored.value);
  const storedModels = storedFieldsOf(provider.models);
  const models = entity.models && Object.fromEntries(Object.entries(entity.models).map(([id, model]) => {
    const storedModel = storedFieldsOf(storedModels[id]);
    const capabilities = unprojectedFieldsOf(storedFieldsOf(storedModel.capabilities), PROJECTED_CAPABILITY_KEYS);
    const restored = { ...unprojectedFieldsOf(storedModel, PROJECTED_MODEL_KEYS), ...model };
    if (Object.keys(capabilities).length > 0) restored.capabilities = { ...capabilities, ...model.capabilities };
    return [id, restored];
  }));
  const restored: ProviderEntity = { ...unprojectedFieldsOf(provider, PROJECTED_PROVIDER_KEYS), ...entity };
  if (models) restored.models = models;
  return restored;
}

import { z } from 'zod';
import {
  CONFIG_FILE,
  readConfigLayers,
  refuseReadOnlyConfig,
  throwIfLayerError,
  getConfigForPath,
  getConfigSourcePaths,
  readConfigLayer,
  writeConfig,
} from './config-files.js';
import {
  readSectionEntry,
  writeSectionEntry,
  deleteSectionEntry,
  toModelVariants,
  toProviderEntity,
  readStoredProviderEntry,
  toProviderPackage,
} from './config-v2.js';
import { withUnprojectedProviderFields } from './provider-unprojected-fields.js';
import { providerDiscoverySchema } from './provider-discovery-schema.js';
import { isBoolean, isRecord, isString } from '../shared/object-guards.js';
import type { OpenCodeConfigLayers } from './config-files.js';
import { canonicalSourceConnectionError, readInheritedProviderCanonical, type ProviderConfigLayers } from './inherited-canonical.js';
import type { ProviderEntity, ProviderModelEntity } from './config-v2.js';
import type { SectionLookup } from './config-v2-contracts.js';
import { isModelModality, toModelModalities } from './model-modalities.js';

export interface CustomProviderConfig {
  discovery?: ProviderEntity['discovery'] | null;
  package: string;
  name: string;
  canonical?: string | null;
  settings: { baseURL: string; tls?: ClientCertificate | null };
  headers?: Record<string, string>;
  models: Record<string, CustomProviderModel>;
  env?: string[];
}

export type CustomProviderModel = Omit<ProviderModelEntity, 'cost'> & { modelID: string; name: string; renamedFrom?: string; cost?: ModelPrice | null };
export type CustomProviderValidation =
  | { ok: false; error: string }
  | { ok: true; value: { providerId: string; config: CustomProviderConfig } };

interface ClientCertificate {
  cert: string;
  key: string;
  passphrase?: string;
}

interface ProviderValidationOptions {
  hasStoredAuth?: boolean;
  layers?: ProviderConfigLayers<object>;
  storedPackage?: string | undefined;
}

const MODEL_TYPE_SCHEMA = z.string().trim().min(1);
const PROVIDER_ID_PATTERN = /^[a-z0-9][a-z0-9-_]*$/;
const BASE_URL_PATTERN = /^https?:\/\//;
const OPENAI_COMPATIBLE_PACKAGE = 'aisdk:@ai-sdk/openai-compatible';
export const OPENAI_COMPATIBLE_IMAGE_PACKAGE = '@opencode/ai/providers/openai-compatible/images';
const ANTHROPIC_PACKAGES = new Set(['aisdk:@ai-sdk/anthropic', '@opencode/ai/providers/anthropic', '@opencode/ai/providers/anthropic-compatible']);
const CUSTOM_PROVIDER_PACKAGES = new Set([
  OPENAI_COMPATIBLE_PACKAGE,
  'aisdk:@ai-sdk/openai',
  'aisdk:@ai-sdk/anthropic',
  '@opencode/ai/providers/openai-compatible',
  '@opencode/ai/providers/openai-compatible/responses',
  '@opencode/ai/providers/openai-compatible-responses',
  '@opencode/ai/providers/openai',
  '@opencode/ai/providers/openai/chat',
  '@opencode/ai/providers/openai/responses',
  '@opencode/ai/providers/anthropic',
  '@opencode/ai/providers/anthropic-compatible',
]);
export const isOpenAIImageProviderPackage = (pkg: string | undefined) =>
  Boolean(pkg && CUSTOM_PROVIDER_PACKAGES.has(pkg) && !ANTHROPIC_PACKAGES.has(pkg));
const isKeptStoredPackage = (packageName: string, storedPackage: string | undefined) =>
  packageName === storedPackage && !packageName.startsWith('aisdk:@opencode/');
const CANONICAL_PROVIDER_SCHEMA = z.string().trim().regex(/^\S+$/);
const PRICE_SCHEMA = z.number().nonnegative();
const MODEL_PRICE_SCHEMA = z.strictObject({
  input: PRICE_SCHEMA,
  output: PRICE_SCHEMA,
  cache: z.strictObject({ read: PRICE_SCHEMA.optional(), write: PRICE_SCHEMA.optional() }).optional(),
});
type ModelPrice = z.infer<typeof MODEL_PRICE_SCHEMA>;

const isPositiveSafeInteger = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) > 0;

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(isString);

function providerExistsIn(config: OpenCodeConfigLayers['userConfig'], providerId: string) {
  return readSectionEntry(config, 'providers', providerId).value !== undefined;
}

function getUserProviderPath(layers: OpenCodeConfigLayers, providerId: string) {
  const { userPath, userOverridePath } = layers.paths;
  return userOverridePath && providerExistsIn(layers.userOverrideConfig, providerId) ? userOverridePath : userPath;
}

export function checkProviderRemoval(providerId: string, directory: string | null) {
  const layers = readConfigLayers(directory);
  const known = new Set(Object.values(layers.paths));
  for (const file of getConfigSourcePaths(directory)) {
    if (!file || known.has(file)) continue;
    const layer = readConfigLayer(file);
    if (layer.error || providerExistsIn(layer.config, providerId)) throw new Error('Provider has an additional configuration source');
  }
  let removable = false;
  for (const file of new Set(Object.values(layers.paths))) {
    if (!file) continue;
    throwIfLayerError(layers, file);
    if (providerExistsIn(getConfigForPath(layers, file), providerId)) {
      refuseReadOnlyConfig(file);
      removable = true;
    }
  }
  return removable;
}

function getProviderSources(providerId: string, workingDirectory: string | null) {
  const layers = readConfigLayers(workingDirectory);
  const { userConfig, userOverrideConfig, projectConfig, customConfig, paths } = layers;
  const userPath = getUserProviderPath(layers, providerId);

  return {
    sources: {
      auth: { exists: false },
      user: { exists: providerExistsIn(getConfigForPath(layers, userPath), providerId), path: userPath },
      project: { exists: providerExistsIn(projectConfig, providerId), path: paths.projectPath || null },
      custom: { exists: providerExistsIn(customConfig, providerId), path: paths.customPath },
    },
    config: readStoredProviderEntry([customConfig, projectConfig, userOverrideConfig, userConfig], providerId),
    inheritedCanonical: readInheritedProviderCanonical(layers, providerId),
  };
}

function validateCustomProviderConfig<Config>(providerId: string, config: Config, options: ProviderValidationOptions = {}): CustomProviderValidation {
  if (!providerId || !isString(providerId) || !PROVIDER_ID_PATTERN.test(providerId)) {
    return { ok: false, error: 'Provider ID must match /^[a-z0-9][a-z0-9-_]*$/' };
  }

  if (!isRecord(config)) {
    return { ok: false, error: 'Provider config must be an object' };
  }

  const name = isString(config.name) ? config.name.trim() : '';
  if (!name) {
    return { ok: false, error: 'Provider name is required' };
  }

  const packageName = toProviderPackage(config.package ?? config.npm) || OPENAI_COMPATIBLE_PACKAGE;
  if (!CUSTOM_PROVIDER_PACKAGES.has(packageName) && !isKeptStoredPackage(packageName, options.storedPackage)) {
    return { ok: false, error: 'Custom providers must use @ai-sdk/openai-compatible, @ai-sdk/openai, @ai-sdk/anthropic, or a supported built-in OpenCode adapter' };
  }

  const settingsBlock = isRecord(config.settings)
    ? config.settings
    : (isRecord(config.options) ? config.options : null);
  if (!settingsBlock) {
    return { ok: false, error: 'Provider settings are required' };
  }

  const baseURL = isString(settingsBlock.baseURL) ? settingsBlock.baseURL.trim() : '';
  if (!baseURL) {
    return { ok: false, error: 'Base URL is required' };
  }
  if (!BASE_URL_PATTERN.test(baseURL)) {
    return { ok: false, error: 'Base URL must start with http:// or https://' };
  }

  const discovery = providerDiscoverySchema.nullish().safeParse(config.discovery);
  if (!discovery.success || (discovery.data && ['bifrost', 'kong', 'litellm', 'portkey'].includes(providerId))) {
    return { ok: false, error: 'Invalid model discovery settings for this provider' };
  }
  const models = isRecord(config.models) ? config.models : null;
  if (!models || (!discovery.data && Object.keys(models).length === 0)) {
    return { ok: false, error: 'At least one model is required' };
  }

  const normalizedModels: CustomProviderConfig['models'] = {};
  for (const [modelId, modelValue] of Object.entries(models)) {
    const trimmedId = modelId.trim();
    if (!trimmedId) {
      return { ok: false, error: 'Model id is required' };
    }
    if (!isRecord(modelValue)) {
      return { ok: false, error: `Model "${trimmedId}" must be an object` };
    }
    const modelName = isString(modelValue.name) ? modelValue.name.trim() : '';
    if (!modelName) {
      return { ok: false, error: `Model "${trimmedId}" requires a name` };
    }
    const normalizedModel: CustomProviderModel = { modelID: isString(modelValue.modelID) && modelValue.modelID.trim() || trimmedId, name: modelName };
    normalizedModels[trimmedId] = normalizedModel;
    const renamedFrom = isString(modelValue.renamedFrom) ? modelValue.renamedFrom.trim() : '';
    if (renamedFrom && renamedFrom !== trimmedId) normalizedModel.renamedFrom = renamedFrom;
    const modelType = MODEL_TYPE_SCHEMA.safeParse(modelValue.type).data;
    if (modelType) normalizedModel.type = modelType;
    if (isRecord(modelValue.limit)) {
      const context = modelValue.limit.context;
      const output = modelValue.limit.output;
      if (context != null && !isPositiveSafeInteger(context)) {
        return { ok: false, error: `Model "${trimmedId}" context limit must be a positive integer` };
      }
      if (output != null && !isPositiveSafeInteger(output)) {
        return { ok: false, error: `Model "${trimmedId}" output limit must be a positive integer` };
      }
      const limit: Record<string, number | null> = {};
      if (context !== undefined) limit.context = context;
      if (output !== undefined) limit.output = output;
      if (Object.keys(limit).length > 0) normalizedModel.limit = limit;
    }
    if (isRecord(modelValue.capabilities)) {
      const input = modelValue.capabilities.input;
      const output = modelValue.capabilities.output;
      const tools = modelValue.capabilities.tools;
      if (input !== undefined && !isStringList(input)) {
        return { ok: false, error: `Model "${trimmedId}" input capabilities are invalid` };
      }
      if (output !== undefined && !isStringList(output)) {
        return { ok: false, error: `Model "${trimmedId}" output capabilities are invalid` };
      }
      if (tools !== undefined && !isBoolean(tools)) {
        return { ok: false, error: `Model "${trimmedId}" tools capability must be a boolean` };
      }
      const capabilities: NonNullable<CustomProviderModel['capabilities']> = {};
      if (isBoolean(tools)) capabilities.tools = tools;
      if (input !== undefined) capabilities.input = toModelModalities(input);
      if (output !== undefined) capabilities.output = toModelModalities(output);
      if (Object.keys(capabilities).length > 0) normalizedModel.capabilities = capabilities;
    }
    if (Array.isArray(modelValue.variants)) {
      normalizedModel.variants = toModelVariants(modelValue.variants);
    }
    if (modelValue.cost === null) {
      normalizedModel.cost = null;
    } else if (modelValue.cost !== undefined) {
      const price = MODEL_PRICE_SCHEMA.safeParse(modelValue.cost);
      if (!price.success) {
        return { ok: false, error: `Model "${trimmedId}" prices need input and output, each a number of 0 or more` };
      }
      const { cache, ...base } = price.data;
      normalizedModel.cost = cache && Object.keys(cache).length > 0 ? { ...base, cache } : base;
    }
  }

  const tls = validateClientCertificate(settingsBlock.tls);
  if (!tls.ok) return tls;

  let canonical: string | null | undefined;
  if (config.canonical === undefined || config.canonical === null) {
    canonical = config.canonical;
  } else {
    canonical = CANONICAL_PROVIDER_SCHEMA.safeParse(config.canonical).data;
    if (!canonical) return { ok: false, error: 'Canonical provider must be a provider ID' };
    const connectionError = options.layers && canonicalSourceConnectionError(options.layers, providerId, canonical);
    if (connectionError) return { ok: false, error: connectionError };
  }

  const normalized: CustomProviderConfig = {
    package: packageName,
    name,
    settings: { baseURL },
    models: normalizedModels,
  };
  if (tls.value !== undefined) normalized.settings.tls = tls.value;
  if (discovery.data !== undefined) normalized.discovery = discovery.data;
  if (canonical !== undefined) normalized.canonical = canonical;

  let env: string[] = [];
  if (Array.isArray(config.env)) {
    env = config.env
      .filter((entry: unknown): entry is string => isString(entry) && entry.trim().length > 0)
      .map((entry) => entry.trim());
    if (env.length > 0) {
      normalized.env = env;
    }
  }

  const hasStoredAuth = Boolean(options.hasStoredAuth);
  if (env.length === 0 && !hasStoredAuth) {
    return {
      ok: false,
      error: 'API key or {env:VAR} credentials are required',
    };
  }

  const headerSource = isRecord(config.headers) ? config.headers : settingsBlock.headers;
  if (isRecord(headerSource)) {
    const headers: Record<string, string> = {};
    for (const [headerKey, headerValue] of Object.entries(headerSource)) {
      if (!headerKey.trim()) {
        continue;
      }
      if (!isString(headerValue) || !headerValue.trim()) {
        return { ok: false, error: `Header "${headerKey}" requires a non-empty value` };
      }
      headers[headerKey.trim()] = headerValue.trim();
    }
    if (Object.keys(headers).length > 0) {
      normalized.headers = headers;
    }
  }

  return { ok: true, value: { providerId, config: normalized } };
}

const CLIENT_CERTIFICATE_SCHEMA = z.object({
  cert: z.string().trim().min(1),
  key: z.string().trim().min(1),
  passphrase: z.string().optional(),
});

function validateClientCertificate(value: Parameters<typeof CLIENT_CERTIFICATE_SCHEMA.safeParse>[0]): { ok: true; value: ClientCertificate | null | undefined } | { ok: false; error: string } {
  if (value === undefined || value === null) return { ok: true, value };
  const parsed = CLIENT_CERTIFICATE_SCHEMA.safeParse(value);
  if (!parsed.success) return { ok: false, error: 'A client certificate needs both the certificate and the key' };
  const certificate: ClientCertificate = { cert: parsed.data.cert, key: parsed.data.key };
  if (parsed.data.passphrase?.trim()) certificate.passphrase = parsed.data.passphrase;
  return { ok: true, value: certificate };
}

function assertStoredOrKnownModalities(
  modelId: string,
  capabilities: ProviderModelEntity['capabilities'],
  stored: ProviderModelEntity['capabilities'],
) {
  if (!capabilities) return;
  for (const target of ['input', 'output'] as const) {
    const storedList = stored?.[target] ?? [];
    if (capabilities[target]?.some((entry) => !isModelModality(entry) && !storedList.includes(entry))) {
      throw Object.assign(new Error(`Model "${modelId}" ${target} capabilities are invalid`), { statusCode: 400 });
    }
  }
}

function withRenamedModels(value: SectionLookup['value'], models: CustomProviderConfig['models']): SectionLookup['value'] {
  if (!isRecord(value) || !isRecord(value.models)) return value;
  const storedModels = new Map(Object.entries(value.models));
  const renames = new Map(Object.entries(models).flatMap(([id, { renamedFrom }]) =>
    renamedFrom && storedModels.has(renamedFrom) ? [[id, renamedFrom] as const] : []));
  if (renames.size === 0) return value;
  const movedAway = new Set(renames.values());
  const carried = Object.keys(models).flatMap((id) => {
    const source = renames.get(id) ?? (movedAway.has(id) ? undefined : id);
    return source !== undefined && storedModels.has(source) ? [[id, storedModels.get(source)] as const] : [];
  });
  return { ...value, models: Object.fromEntries(carried) };
}

function mergeCustomProviderConfig(lookup: Pick<SectionLookup, 'value' | 'legacy'>, normalizedConfig: CustomProviderConfig): ProviderEntity {
  const stored = { legacy: lookup.legacy, value: withRenamedModels(lookup.value, normalizedConfig.models) };
  const existing = toProviderEntity(stored.value);
  const mergedSettings = { ...(existing.settings ?? {}), ...(normalizedConfig.settings ?? {}) } satisfies ProviderEntity['settings'];
  if (mergedSettings.tls === null) delete mergedSettings.tls;

  const existingModels: NonNullable<ProviderEntity['models']> = isRecord(existing.models) ? existing.models : {};
  const normalizedModels = isRecord(normalizedConfig.models) ? normalizedConfig.models : {};
  const switchesToAnthropic = isOpenAIImageProviderPackage(existing.package) && ANTHROPIC_PACKAGES.has(normalizedConfig.package);
  const mergedModels = Object.fromEntries(
    Object.entries(normalizedModels).map(([modelId, normalizedModel]) => {
      const existingModel = existingModels[modelId];
      const mergedModel = { ...existingModel, ...normalizedModel };
      if (normalizedModel.type === 'image' && !mergedModel.package && isOpenAIImageProviderPackage(normalizedConfig.package)) {
        mergedModel.package = OPENAI_COMPATIBLE_IMAGE_PACKAGE;
      } else if (mergedModel.package === OPENAI_COMPATIBLE_IMAGE_PACKAGE
        && (mergedModel.type === 'image' ? switchesToAnthropic : normalizedModel.type)) {
        delete mergedModel.package;
      }
      if (normalizedModel.limit) {
        mergedModel.limit = { ...existingModel?.limit, ...normalizedModel.limit };
        if (normalizedModel.limit.context === null) delete mergedModel.limit.context;
        if (normalizedModel.limit.output === null) delete mergedModel.limit.output;
        if (Object.keys(mergedModel.limit).length === 0) delete mergedModel.limit;
      }
      assertStoredOrKnownModalities(modelId, normalizedModel.capabilities, existingModel?.capabilities);
      if (normalizedModel.capabilities) {
        mergedModel.capabilities = { ...existingModel?.capabilities, ...normalizedModel.capabilities };
      }
      if (Array.isArray(mergedModel.variants) && mergedModel.variants.length === 0) {
        delete mergedModel.variants;
      }
      if (normalizedModel.cost !== undefined) {
        const storedCost = existingModel?.cost;
        const storedEntries = Array.isArray(storedCost) ? storedCost : [storedCost];
        const tiers = storedEntries.filter((entry) => isRecord(entry) && isRecord(entry.tier));
        if (normalizedModel.cost) {
          if (tiers.length > 0) mergedModel.cost = [normalizedModel.cost, ...tiers];
        } else if (tiers.length > 0) {
          mergedModel.cost = storedCost && !Array.isArray(storedCost) ? storedCost : tiers;
        } else {
          delete mergedModel.cost;
        }
      }
      return [modelId, mergedModel];
    }),
  );

  const merged = {
    ...existing,
    ...normalizedConfig,
    settings: mergedSettings,
    models: mergedModels,
  };
  if (merged.canonical === null) delete merged.canonical;
  if (!Object.prototype.hasOwnProperty.call(normalizedConfig, 'headers')) {
    delete merged.headers;
  }
  if (!Object.prototype.hasOwnProperty.call(normalizedConfig, 'env')) {
    delete merged.env;
  }
  const entity = withUnprojectedProviderFields(stored, toProviderEntity(merged));
  if (merged.discovery === null) delete entity.discovery;
  return entity;
}

function upsertProviderConfig<Config>(providerId: string, config: Config, workingDirectory: string | null, scope: string = 'user', options: ProviderValidationOptions = {}, beforeWrite?: (entry: ProviderEntity) => void) {
  const layers = readConfigLayers(workingDirectory);
  let targetPath = getUserProviderPath(layers, providerId);

  if (scope === 'project') {
    if (!workingDirectory) {
      throw new Error('Working directory is required for project scope');
    }
    targetPath = layers.paths.projectPath || layers.paths.userPath;
  } else if (scope === 'custom') {
    if (!layers.paths.customPath) {
      throw new Error('Custom config path (OPENCODE_CONFIG) is not set');
    }
    targetPath = layers.paths.customPath;
  } else if (scope !== 'user') {
    throw new Error('Invalid scope');
  }

  const targetConfig = getConfigForPath(layers, targetPath);
  const stored = readSectionEntry(targetConfig, 'providers', providerId);
  const validated = validateCustomProviderConfig(providerId, config, { ...options, layers, storedPackage: toProviderEntity(stored.value).package });
  if (!validated.ok) {
    const error = Object.assign(new Error(validated.error), { statusCode: 400 });
    throw error;
  }
  const mergedConfig = mergeCustomProviderConfig(stored, validated.value.config);
  writeSectionEntry(targetConfig, 'providers', validated.value.providerId, mergedConfig);

  if (Array.isArray(targetConfig.disabled_providers)) {
    targetConfig.disabled_providers = targetConfig.disabled_providers.filter(
      (entry) => entry !== validated.value.providerId,
    );
  }

  const writePath = targetPath || CONFIG_FILE;
  beforeWrite?.(mergedConfig);
  writeConfig(targetConfig, writePath);

  const { userConfig } = layers;
  if (writePath === layers.paths.userOverridePath
    && Array.isArray(userConfig.disabled_providers)
    && userConfig.disabled_providers.includes(validated.value.providerId)) {
    userConfig.disabled_providers = userConfig.disabled_providers.filter(
      (entry) => entry !== validated.value.providerId,
    );
    writeConfig(userConfig, layers.paths.userPath);
  }

  return {
    providerId: validated.value.providerId,
    path: writePath,
    config: mergedConfig,
  };
}

function removeProviderConfig(providerId: string, workingDirectory: string | null, scope: string = 'user') {
  if (!providerId || !isString(providerId)) {
    throw new Error('Provider ID is required');
  }

  const layers = readConfigLayers(workingDirectory);
  let targetPath = getUserProviderPath(layers, providerId);

  if (scope === 'project') {
    if (!workingDirectory) {
      throw new Error('Working directory is required for project scope');
    }
    targetPath = layers.paths.projectPath || layers.paths.userPath;
  } else if (scope === 'custom') {
    if (!layers.paths.customPath) {
      return false;
    }
    targetPath = layers.paths.customPath;
  }

  const targetConfig = getConfigForPath(layers, targetPath);
  if (!deleteSectionEntry(targetConfig, 'providers', providerId)) {
    return false;
  }

  writeConfig(targetConfig, targetPath || CONFIG_FILE);
  console.log(`Removed provider ${providerId} from config: ${targetPath}`);
  return true;
}

function readDisabledProviders(workingDirectory: string | null): string[] {
  const layers = readConfigLayers(workingDirectory);
  const config = getConfigForPath(layers, layers.paths.userPath);
  return Array.isArray(config.disabled_providers)
    ? config.disabled_providers.filter((entry): entry is string => isString(entry) && entry.length > 0)
    : [];
}

function setProviderDisabled(providerId: string, disabled: boolean, workingDirectory: string | null) {
  if (!isString(providerId) || !PROVIDER_ID_PATTERN.test(providerId)) {
    const error = Object.assign(new Error('Invalid provider ID'), { statusCode: 400 });
    throw error;
  }
  const layers = readConfigLayers(workingDirectory);
  const targetPath = layers.paths.userPath;
  const config = getConfigForPath(layers, targetPath);
  const current = Array.isArray(config.disabled_providers)
    ? config.disabled_providers.filter((entry) => entry !== providerId)
    : [];
  const next = disabled ? [...current, providerId] : current;
  if (next.length > 0) config.disabled_providers = next;
  else delete config.disabled_providers;
  writeConfig(config, targetPath || CONFIG_FILE);
  return next;
}

export {
  getProviderSources,
  mergeCustomProviderConfig,
  readDisabledProviders,
  setProviderDisabled,
  removeProviderConfig,
  upsertProviderConfig,
  validateCustomProviderConfig,
};

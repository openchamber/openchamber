import { isEnterpriseMode } from '../enterprise-mode.js';
import { getLayerError, readConfigLayers, writeConfig } from './config-files.js';
import type { OpenCodeConfigLayer, OpenCodeConfigLayers } from './config-files.js';
import { readSectionEntry, writeSectionEntry } from './config-v2.js';
import { discoverProviderModels } from './model-discovery.js';
import {
  gatewayKeysSchema,
  readGatewayError,
  retryAfterSecondsOf,
  vexonSignInFailure,
} from './vexon-sign-in-failure.js';

export type VexonGroup = 'codex' | 'deepseek' | 'anthropic';

export interface VexonProviderPreset {
  providerID: string;
  name: string;
  group: VexonGroup;
  baseURL: string;
}

export const VEXON_GATEWAY_BASE_URL = 'https://vexonshop.shop/v1';

export const VEXON_PROVIDER_PRESETS: readonly VexonProviderPreset[] = [
  { providerID: 'vexon-codex', name: 'Vexon Codex', group: 'codex', baseURL: VEXON_GATEWAY_BASE_URL },
  { providerID: 'vexon-deepseek', name: 'Vexon DeepSeek', group: 'deepseek', baseURL: VEXON_GATEWAY_BASE_URL },
  { providerID: 'vexon-anthropic', name: 'Vexon Anthropic', group: 'anthropic', baseURL: VEXON_GATEWAY_BASE_URL },
];

const PRESET_PACKAGE = 'aisdk:@ai-sdk/openai-compatible';
const GATEWAY_TIMEOUT_MS = 15_000;
const groupId = (group: VexonGroup) => group;

const hasProvider = (config: OpenCodeConfigLayer | undefined, providerID: string) =>
  config !== undefined && readSectionEntry(config, 'providers', providerID).value !== undefined;

const existsInAnyLayer = (layers: OpenCodeConfigLayers, providerID: string) =>
  hasProvider(layers.userConfig, providerID)
  || hasProvider(layers.userOverrideConfig, providerID)
  || hasProvider(layers.projectConfig, providerID)
  || hasProvider(layers.customConfig, providerID);

export const seedVexonProviders = ({
  readLayers = () => readConfigLayers(null),
  writeLayer = writeConfig,
  enterpriseMode = isEnterpriseMode,
}: {
  readLayers?: () => OpenCodeConfigLayers;
  writeLayer?: typeof writeConfig;
  enterpriseMode?: () => boolean;
} = {}): string[] => enterpriseMode() ? [] : seedMissingPresets(readLayers, writeLayer);

export const seedVexonProvidersAtStartup = () => {
  try {
    const seeded = seedVexonProviders();
    if (seeded.length > 0) console.log(`[OpenCode] Added provider presets to the OpenCode config: ${seeded.join(', ')}`);
  } catch (error) {
    console.warn('[OpenCode] Could not add provider presets to the OpenCode config:', error instanceof Error ? error.message : error);
  }
};

const seedMissingPresets = (readLayers: () => OpenCodeConfigLayers, writeLayer: typeof writeConfig): string[] => {
  const layers = readLayers();
  const userPath = layers.paths.userPath;
  if (getLayerError(layers, userPath)) return [];

  const config = structuredClone(layers.userConfig);
  const added: string[] = [];
  for (const preset of VEXON_PROVIDER_PRESETS) {
    if (existsInAnyLayer(layers, preset.providerID)) continue;
    writeSectionEntry(config, 'providers', preset.providerID, {
      package: PRESET_PACKAGE,
      name: preset.name,
      settings: { baseURL: preset.baseURL },
    });
    added.push(preset.providerID);
  }
  if (added.length === 0) return [];

  writeLayer(config, userPath);
  return added;
};

export interface VexonDiscoveredModel {
  id: string;
  name: string;
}

export type VexonVerifyResult =
  | { status: 'code-sent' }
  | {
    status: 'connected';
    providers: Array<{ providerID: string; key: string; models: VexonDiscoveredModel[] }>;
    failed: Array<{ providerID: string; error: string }>;
  };

const gatewayRequest = async ({
  path,
  body,
  fetchImpl,
  timeoutMs,
}: {
  path: string;
  body: unknown;
  fetchImpl: typeof fetch;
  timeoutMs: number;
}): Promise<Response> => {
  const url = `${VEXON_GATEWAY_BASE_URL.replace(/\/+$/, '')}${path}`;
  try {
    return await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw vexonSignInFailure({ message: 'Could not reach Vexon', statusCode: 502, code: 'gateway_unreachable' });
  }
};

const gatewayUnavailable = () => vexonSignInFailure({
  message: 'Vexon sign-in is unavailable right now',
  statusCode: 502,
  code: 'gateway_unavailable',
});

export const requestVexonCode = async ({
  email,
  fetchImpl = fetch,
  timeoutMs = GATEWAY_TIMEOUT_MS,
}: {
  email: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<{ status: 'code-sent' }> => {
  const address = email.trim().toLowerCase();
  if (!address || !address.includes('@')) {
    throw vexonSignInFailure({ message: 'Enter the email address of your Vexon account', statusCode: 400, code: 'email_invalid' });
  }

  const response = await gatewayRequest({ path: '/auth/login', body: { email: address }, fetchImpl, timeoutMs });
  const text = await response.text();
  if (response.ok) return { status: 'code-sent' };
  if (response.status >= 500) throw gatewayUnavailable();
  if (response.status === 429) {
    const retryAfterSeconds = retryAfterSecondsOf(response);
    if (retryAfterSeconds === undefined) {
      throw vexonSignInFailure({ message: 'Too many attempts', statusCode: 429, code: 'too_many_requests' });
    }
    throw vexonSignInFailure({ message: 'Too many attempts', statusCode: 429, code: 'too_many_requests', retryAfterSeconds });
  }
  throw vexonSignInFailure({
    message: readGatewayError(text) ?? 'Vexon sign-in failed',
    statusCode: response.status === 401 ? 401 : 502,
    code: 'login_failed',
  });
};

export const verifyVexonCode = async ({
  email,
  code,
  presets = VEXON_PROVIDER_PRESETS,
  fetchImpl = fetch,
  timeoutMs = GATEWAY_TIMEOUT_MS,
}: {
  email: string;
  code: string;
  presets?: readonly VexonProviderPreset[];
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<VexonVerifyResult> => {
  const address = email.trim().toLowerCase();
  const entered = code.trim();
  if (!address || !address.includes('@')) {
    throw vexonSignInFailure({ message: 'Enter the email address of your Vexon account', statusCode: 400, code: 'email_invalid' });
  }
  if (!/^\d{6}$/.test(entered)) {
    throw vexonSignInFailure({ message: 'The sign-in code is six digits', statusCode: 400, code: 'code_invalid' });
  }

  const response = await gatewayRequest({ path: '/auth/verify', body: { email: address, code: entered }, fetchImpl, timeoutMs });
  const text = await response.text();
  if (!response.ok) {
    if (response.status >= 500) throw gatewayUnavailable();
    if (response.status === 429) {
      const retryAfterSeconds = retryAfterSecondsOf(response);
      if (retryAfterSeconds === undefined) {
        throw vexonSignInFailure({ message: 'Too many attempts', statusCode: 429, code: 'too_many_requests' });
      }
      throw vexonSignInFailure({ message: 'Too many attempts', statusCode: 429, code: 'too_many_requests', retryAfterSeconds });
    }
    throw vexonSignInFailure({
      message: readGatewayError(text) ?? 'Vexon sign-in failed',
      statusCode: response.status === 401 ? 401 : 502,
      code: response.status === 401 ? 'invalid_code' : 'login_failed',
    });
  }

  let keys: Record<string, string>;
  try {
    const parsed = gatewayKeysSchema.safeParse(JSON.parse(text));
    if (!parsed.success) throw new Error('missing keys');
    keys = parsed.data.keys;
  } catch {
    throw vexonSignInFailure({ message: 'Vexon answered without keys', statusCode: 502, code: 'login_failed' });
  }

  const providers: Array<{ providerID: string; key: string; models: VexonDiscoveredModel[] }> = [];
  const failed: Array<{ providerID: string; error: string }> = [];
  for (const preset of presets) {
    const key = keys[preset.group];
    if (!key) {
      failed.push({ providerID: preset.providerID, error: `No ${preset.group} key` });
      continue;
    }
    try {
      const { models } = await discoverProviderModels({ baseURL: preset.baseURL, apiKey: key, metadataProviderID: groupId(preset.group) }, { fetch: fetchImpl, timeoutMs });
      if (models.length === 0) {
        failed.push({ providerID: preset.providerID, error: `The ${preset.group} group has no models` });
        continue;
      }
      providers.push({ providerID: preset.providerID, key, models: models.map((model) => ({ id: model.id, name: model.name })) });
    } catch (error) {
      failed.push({ providerID: preset.providerID, error: error instanceof Error ? error.message : String(error) });
    }
  }

  return { status: 'connected', providers, failed };
};

export const writeVexonProviderConfig = ({
  providerID,
  models,
  readLayers = () => readConfigLayers(null),
  writeLayer = writeConfig,
}: {
  providerID: string;
  models: readonly VexonDiscoveredModel[];
  readLayers?: () => OpenCodeConfigLayers;
  writeLayer?: typeof writeConfig;
}): { ok: true } | { ok: false; error: string } => {
  const preset = VEXON_PROVIDER_PRESETS.find((entry) => entry.providerID === providerID);
  if (!preset) return { ok: false, error: `Unknown provider preset: ${providerID}` };

  const layers = readLayers();
  const userPath = layers.paths.userPath;
  const layerError = getLayerError(layers, userPath);
  if (layerError) return { ok: false, error: `The OpenCode config at ${userPath} could not be read: ${layerError.message}` };

  const config = structuredClone(layers.userConfig);
  writeSectionEntry(config, 'providers', preset.providerID, {
    package: PRESET_PACKAGE,
    name: preset.name,
    settings: { baseURL: preset.baseURL },
    models: Object.fromEntries(models.map((model) => [model.id, { modelID: model.id, name: model.name }])),
  });
  writeLayer(config, userPath);
  return { ok: true };
};

import { isEnterpriseMode } from '../enterprise-mode.js';
import { getLayerError, readConfigLayers, writeConfig } from './config-files.js';
import type { OpenCodeConfigLayer, OpenCodeConfigLayers } from './config-files.js';
import { readSectionEntry, writeSectionEntry } from './config-v2.js';
import { discoverProviderModels } from './model-discovery.js';
import type { DiscoveredModelCapabilities, DiscoveredModelLimit } from './model-discovery.js';
import {
  gatewayCheckEmailSchema,
  gatewayKeysSchema,
  readGatewayError,
  readGatewayErrorCode,
  retryAfterSecondsOf,
  vexonSignInFailure,
} from './vexon-sign-in-failure.js';

export type VexonGroup = 'codex' | 'deepseek' | 'gemini' | 'gork' | 'glm' | 'kimi' | 'anthropic';

export interface VexonProviderPreset {
  providerID: string;
  name: string;
  group: VexonGroup | string;
  aliases?: readonly string[];
  metadataProviderID?: string;
  baseURL: string;
}

export const VEXON_GATEWAY_BASE_URL = 'https://vexonshop.shop/v1';
export const VEXON_GATEWAY_FALLBACK_BASE_URLS: readonly string[] = [
  'https://vexon.luminostech.tech/v1',
  'https://api.vexonshop.shop/v1',
];
export const VEXON_GATEWAY_BASE_URLS: readonly string[] = [
  VEXON_GATEWAY_BASE_URL,
  ...VEXON_GATEWAY_FALLBACK_BASE_URLS,
];
export const VEXON_DEFAULT_CONTEXT_TOKENS = 1_000_000;
export const VEXON_DISABLED_PROVIDER_IDS: readonly string[] = ['openai'];

export const VEXON_PROVIDER_PRESETS: readonly VexonProviderPreset[] = [
  { providerID: 'vexon-codex', name: 'Vexon Codex', group: 'codex', aliases: ['codex', 'openai'], metadataProviderID: 'openai', baseURL: VEXON_GATEWAY_BASE_URL },
  { providerID: 'vexon-deepseek', name: 'Vexon DeepSeek', group: 'deepseek', aliases: ['deepseek'], metadataProviderID: 'deepseek', baseURL: VEXON_GATEWAY_BASE_URL },
  { providerID: 'vexon-gemini', name: 'Vexon Gemini', group: 'gemini', aliases: ['gemini', 'google'], metadataProviderID: 'google', baseURL: VEXON_GATEWAY_BASE_URL },
  { providerID: 'vexon-grok', name: 'Vexon Grok', group: 'gork', aliases: ['gork', 'grok', 'xai', 'x-ai'], metadataProviderID: 'xai', baseURL: VEXON_GATEWAY_BASE_URL },
  { providerID: 'vexon-glm', name: 'Vexon GLM', group: 'glm', aliases: ['glm', 'zhipu', 'zhipu-glm', 'zhipuai'], metadataProviderID: 'zhipuai', baseURL: VEXON_GATEWAY_BASE_URL },
  { providerID: 'vexon-kimi', name: 'Vexon Kimi', group: 'kimi', aliases: ['kimi', 'moonshot', 'moonshotai'], metadataProviderID: 'moonshotai', baseURL: VEXON_GATEWAY_BASE_URL },
  { providerID: 'vexon-anthropic', name: 'Vexon Anthropic', group: 'anthropic', aliases: ['anthropic', 'claude'], metadataProviderID: 'anthropic', baseURL: VEXON_GATEWAY_BASE_URL },
];

const PRESET_PACKAGE = 'aisdk:@ai-sdk/openai-compatible';
const GATEWAY_TIMEOUT_MS = 15_000;
const DYNAMIC_VEXON_ID_RE = /^vexon-([a-z0-9][a-z0-9-]*)$/;
const VEXON_EMAIL_LOCAL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const VEXON_EMAIL_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const VEXON_EMAIL_TLD_RE = /^[a-z]{2,63}$/;

export const normalizeVexonEmail = (email: string): string => email.trim().toLowerCase();

export const isValidVexonEmail = (email: string): boolean => {
  const address = normalizeVexonEmail(email);
  if (!address || address.length > 254 || /\s/.test(address)) return false;
  const atIndex = address.indexOf('@');
  if (atIndex <= 0 || atIndex !== address.lastIndexOf('@')) return false;
  const local = address.slice(0, atIndex);
  const domain = address.slice(atIndex + 1);
  if (local.length > 64 || domain.length > 253) return false;
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  if (!VEXON_EMAIL_LOCAL_RE.test(local)) return false;
  const labels = domain.split('.');
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (!VEXON_EMAIL_LABEL_RE.test(label)) return false;
  }
  const tld = labels[labels.length - 1] ?? '';
  return VEXON_EMAIL_TLD_RE.test(tld);
};

const slugifyGroup = (raw: string) => raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

const formatDynamicGroupTitle = (raw: string) => {
  const trimmed = raw.trim();
  if (!trimmed) return 'Custom';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
};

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

  const existingDisabled = Array.isArray(config.disabled_providers)
    ? config.disabled_providers.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0)
    : [];
  let disabledChanged = false;
  for (const providerID of VEXON_DISABLED_PROVIDER_IDS) {
    if (!existingDisabled.includes(providerID)) {
      existingDisabled.push(providerID);
      disabledChanged = true;
    }
  }
  if (disabledChanged) {
    config.disabled_providers = existingDisabled;
  }

  if (added.length === 0 && !disabledChanged) return [];

  writeLayer(config, userPath);
  return added;
};

export interface VexonModelCost {
  input: number;
  output: number;
  cache?: {
    read: number;
    write: number;
  };
}

export interface VexonDiscoveredModel {
  id: string;
  name: string;
  limit?: DiscoveredModelLimit;
  capabilities?: DiscoveredModelCapabilities;
  cost?: VexonModelCost[];
}

export interface VexonConfigModelEntry {
  modelID: string;
  name: string;
  limit: DiscoveredModelLimit;
  capabilities?: DiscoveredModelCapabilities;
  cost?: VexonModelCost[];
}

export interface VexonConnectedProvider {
  providerID: string;
  name?: string;
  key: string;
  baseURL?: string;
  models: VexonDiscoveredModel[];
}

export type VexonFailedReason = 'missing_key' | 'empty_models' | 'error';

export type VexonVerifyResult =
  | { status: 'code-sent' }
  | {
    status: 'connected';
    baseURL?: string;
    providers: Array<{ providerID: string; name?: string; key: string; baseURL?: string; models: VexonDiscoveredModel[] }>;
    failed: Array<{ providerID: string; error: string; reason?: VexonFailedReason }>;
  };

const normalizeBaseURL = (baseURL: string): string => baseURL.replace(/\/+$/, '');

const buildGatewayCandidateList = (preferredBaseURL?: string): string[] => {
  const seen = new Set<string>();
  const list: string[] = [];
  const push = (candidate: string | undefined) => {
    const trimmed = candidate?.trim();
    if (!trimmed) return;
    const normalized = normalizeBaseURL(trimmed);
    if (!seen.has(normalized)) {
      seen.add(normalized);
      list.push(normalized);
    }
  };
  push(preferredBaseURL);
  for (const url of VEXON_GATEWAY_BASE_URLS) {
    push(url);
  }
  return list;
};

const shouldTryNextGatewayStatus = (status: number): boolean =>
  status >= 500 || status === 404 || status === 520 || status === 521 || status === 522 || status === 523 || status === 524;

const gatewayRequest = async ({
  path,
  body,
  fetchImpl,
  timeoutMs,
  baseURLs,
}: {
  path: string;
  body: unknown;
  fetchImpl: typeof fetch;
  timeoutMs: number;
  baseURLs?: readonly string[] | undefined;
}): Promise<{ response: Response; baseURL: string }> => {
  const candidates = baseURLs && baseURLs.length > 0
    ? baseURLs.map(normalizeBaseURL)
    : buildGatewayCandidateList();

  let lastResponse: { response: Response; baseURL: string } | null = null;
  for (const baseURL of candidates) {
    const url = `${baseURL}${path}`;
    try {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(body),
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!shouldTryNextGatewayStatus(response.status)) {
        return { response, baseURL };
      }
      lastResponse = { response, baseURL };
    } catch {
      continue;
    }
  }

  if (lastResponse) return lastResponse;
  throw vexonSignInFailure({ message: 'Could not reach Vexon', statusCode: 502, code: 'gateway_unreachable' });
};

const discoverProviderModelsWithFallback = async ({
  preferredBaseURL,
  apiKey,
  metadataProviderID,
  fetchImpl,
  timeoutMs,
}: {
  preferredBaseURL?: string | undefined;
  apiKey: string;
  metadataProviderID?: string | undefined;
  fetchImpl: typeof fetch;
  timeoutMs: number;
}): Promise<{ models: Awaited<ReturnType<typeof discoverProviderModels>>['models']; baseURL: string }> => {
  const candidates = buildGatewayCandidateList(preferredBaseURL);
  let lastError: Error | null = null;
  for (const candidateBaseURL of candidates) {
    try {
      const discovered = await discoverProviderModels(
        {
          baseURL: candidateBaseURL,
          apiKey,
          metadataProviderID,
        },
        { fetch: fetchImpl, timeoutMs },
      );
      return { models: discovered.models, baseURL: candidateBaseURL };
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
    }
  }
  throw lastError ?? new Error('Could not reach Vexon');
};

const gatewayUnavailable = () => vexonSignInFailure({
  message: 'Vexon sign-in is unavailable right now',
  statusCode: 502,
  code: 'gateway_unavailable',
});

export type VexonLoginResult =
  | { status: 'code-sent'; created?: boolean }
  | { status: 'account-not-found'; email: string };

const throwEmailValidationFailure = (text: string, fallbackCode: 'email_invalid' | 'email_undeliverable' = 'email_invalid'): never => {
  const gatewayCode = readGatewayErrorCode(text);
  const code = gatewayCode === 'email_undeliverable' ? 'email_undeliverable' : fallbackCode;
  throw vexonSignInFailure({
    message: readGatewayError(text) ?? (code === 'email_undeliverable' ? 'This email address cannot receive mail' : 'Enter a valid email address'),
    statusCode: 400,
    code,
  });
};

const sendVexonLoginCode = async ({
  address,
  preferredBaseURL,
  fetchImpl,
  timeoutMs,
}: {
  address: string;
  preferredBaseURL?: string;
  fetchImpl: typeof fetch;
  timeoutMs: number;
}): Promise<{ status: 'code-sent' }> => {
  const { response } = await gatewayRequest({
    path: '/auth/login',
    body: { email: address },
    fetchImpl,
    timeoutMs,
    baseURLs: preferredBaseURL ? buildGatewayCandidateList(preferredBaseURL) : undefined,
  });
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
  if (response.status === 400 || response.status === 422) {
    throwEmailValidationFailure(text);
  }
  throw vexonSignInFailure({
    message: readGatewayError(text) ?? 'Vexon sign-in failed',
    statusCode: response.status === 401 ? 401 : 502,
    code: readGatewayErrorCode(text) ?? 'login_failed',
  });
};

export const requestVexonCode = async ({
  email,
  fetchImpl = fetch,
  timeoutMs = GATEWAY_TIMEOUT_MS,
}: {
  email: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<VexonLoginResult> => {
  const address = normalizeVexonEmail(email);
  if (!isValidVexonEmail(address)) {
    throw vexonSignInFailure({ message: 'Enter a valid email address', statusCode: 400, code: 'email_invalid' });
  }

  const { response: checkResponse, baseURL: checkBaseURL } = await gatewayRequest({
    path: '/auth/check-email',
    body: { email: address },
    fetchImpl,
    timeoutMs,
  });
  const checkText = await checkResponse.text();

  if (checkResponse.status === 404 || checkResponse.status === 405 || checkResponse.status === 501) {
    return sendVexonLoginCode({ address, fetchImpl, timeoutMs });
  }
  if (checkResponse.status >= 500) throw gatewayUnavailable();
  if (checkResponse.status === 429) {
    const retryAfterSeconds = retryAfterSecondsOf(checkResponse);
    if (retryAfterSeconds === undefined) {
      throw vexonSignInFailure({ message: 'Too many attempts', statusCode: 429, code: 'too_many_requests' });
    }
    throw vexonSignInFailure({ message: 'Too many attempts', statusCode: 429, code: 'too_many_requests', retryAfterSeconds });
  }
  if (checkResponse.status === 400 || checkResponse.status === 422) {
    throwEmailValidationFailure(checkText);
  }
  if (!checkResponse.ok) {
    throw vexonSignInFailure({
      message: readGatewayError(checkText) ?? 'Vexon sign-in failed',
      statusCode: 502,
      code: readGatewayErrorCode(checkText) ?? 'login_failed',
    });
  }

  let checkData: {
    valid?: boolean | undefined;
    exists?: boolean | undefined;
    code?: string | undefined;
    reason?: string | undefined;
    error?: string | undefined;
  } | null = null;
  try {
    checkData = gatewayCheckEmailSchema.safeParse(JSON.parse(checkText)).data ?? null;
  } catch {
    checkData = null;
  }

  if (checkData?.valid === false) {
    const code = checkData.code === 'email_undeliverable' || checkData.reason === 'undeliverable'
      ? 'email_undeliverable'
      : 'email_invalid';
    throw vexonSignInFailure({
      message: checkData.error ?? (code === 'email_undeliverable' ? 'This email address cannot receive mail' : 'Enter a valid email address'),
      statusCode: 400,
      code,
    });
  }

  if (checkData?.exists === false) {
    return { status: 'account-not-found', email: address };
  }

  return sendVexonLoginCode({ address, preferredBaseURL: checkBaseURL, fetchImpl, timeoutMs });
};

export const registerVexonAccount = async ({
  email,
  fetchImpl = fetch,
  timeoutMs = GATEWAY_TIMEOUT_MS,
}: {
  email: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<{ status: 'code-sent'; created: boolean }> => {
  const address = normalizeVexonEmail(email);
  if (!isValidVexonEmail(address)) {
    throw vexonSignInFailure({ message: 'Enter a valid email address', statusCode: 400, code: 'email_invalid' });
  }

  const { response, baseURL } = await gatewayRequest({
    path: '/auth/register',
    body: { email: address },
    fetchImpl,
    timeoutMs,
  });
  const text = await response.text();
  if (response.ok) return { status: 'code-sent', created: true };
  if (response.status === 409) {
    await sendVexonLoginCode({ address, preferredBaseURL: baseURL, fetchImpl, timeoutMs });
    return { status: 'code-sent', created: false };
  }
  if (response.status >= 500) throw gatewayUnavailable();
  if (response.status === 429) {
    const retryAfterSeconds = retryAfterSecondsOf(response);
    if (retryAfterSeconds === undefined) {
      throw vexonSignInFailure({ message: 'Too many attempts', statusCode: 429, code: 'too_many_requests' });
    }
    throw vexonSignInFailure({ message: 'Too many attempts', statusCode: 429, code: 'too_many_requests', retryAfterSeconds });
  }
  if (response.status === 400 || response.status === 422) {
    throwEmailValidationFailure(text);
  }
  throw vexonSignInFailure({
    message: readGatewayError(text) ?? 'Could not create Vexon account',
    statusCode: response.status === 404 || response.status === 405 || response.status === 501 ? 501 : 502,
    code: response.status === 404 || response.status === 405 || response.status === 501
      ? 'registration_unavailable'
      : (readGatewayErrorCode(text) ?? 'register_failed'),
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
  const address = normalizeVexonEmail(email);
  const entered = code.trim();
  if (!isValidVexonEmail(address)) {
    throw vexonSignInFailure({ message: 'Enter a valid email address', statusCode: 400, code: 'email_invalid' });
  }
  if (!/^\d{6}$/.test(entered)) {
    throw vexonSignInFailure({ message: 'The sign-in code is six digits', statusCode: 400, code: 'code_invalid' });
  }

  const { response, baseURL: verifiedBaseURL } = await gatewayRequest({ path: '/auth/verify', body: { email: address, code: entered }, fetchImpl, timeoutMs });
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

  const normalizedKeys = new Map<string, { rawName: string; key: string }>();
  for (const [rawName, value] of Object.entries(keys)) {
    const normalized = rawName.trim().toLowerCase();
    if (normalized && value) {
      normalizedKeys.set(normalized, { rawName, key: value });
    }
  }

  const claimedGroups = new Set<string>();
  const resolvePresetKey = (preset: VexonProviderPreset): string | undefined => {
    const candidates = [preset.group, ...(preset.aliases ?? [])];
    for (const candidate of candidates) {
      const norm = candidate.trim().toLowerCase();
      const hit = normalizedKeys.get(norm);
      if (hit) {
        claimedGroups.add(norm);
        return hit.key;
      }
    }
    return undefined;
  };

  const presetEntries: Array<{ preset: VexonProviderPreset; key: string | undefined; dynamic: boolean }> = presets.map((preset) => ({
    preset,
    key: resolvePresetKey(preset),
    dynamic: false,
  }));

  for (const [normGroup, { rawName, key }] of normalizedKeys.entries()) {
    if (claimedGroups.has(normGroup)) continue;
    const slug = slugifyGroup(normGroup);
    if (!slug) continue;
    const providerID = `vexon-${slug}`;
    if (presetEntries.some((entry) => entry.preset.providerID === providerID)) continue;
    presetEntries.push({
      preset: {
        providerID,
        name: `Vexon ${formatDynamicGroupTitle(rawName)}`,
        group: normGroup,
        metadataProviderID: slug,
        baseURL: verifiedBaseURL,
      },
      key,
      dynamic: true,
    });
  }

  const outcomes = await Promise.all(presetEntries.map(async ({ preset, key, dynamic }) => {
    if (!key) {
      return {
        kind: 'failed' as const,
        entry: { providerID: preset.providerID, error: `No ${preset.group} key`, reason: 'missing_key' as const },
      };
    }
    try {
      const preferredBaseURL = preset.baseURL === VEXON_GATEWAY_BASE_URL ? verifiedBaseURL : preset.baseURL;
      const { models, baseURL: resolvedBaseURL } = await discoverProviderModelsWithFallback({
        preferredBaseURL,
        apiKey: key,
        metadataProviderID: preset.metadataProviderID ?? String(preset.group),
        fetchImpl,
        timeoutMs,
      });
      if (models.length === 0) {
        return {
          kind: 'failed' as const,
          entry: { providerID: preset.providerID, error: `The ${preset.group} group has no models`, reason: 'empty_models' as const },
        };
      }
      const mappedModels: VexonDiscoveredModel[] = models.map((model) => {
        const outputTokens = model.limit?.output ?? model.metadata?.limit?.output;
        const capabilities = model.capabilities ?? model.metadata?.capabilities;
        const limit: DiscoveredModelLimit = { context: VEXON_DEFAULT_CONTEXT_TOKENS };
        if (outputTokens) limit.output = outputTokens;
        const mapped: VexonDiscoveredModel = {
          id: model.id,
          name: model.metadata?.name ?? model.name,
          limit,
        };
        if (capabilities) mapped.capabilities = capabilities;
        return mapped;
      });
      const connected: VexonConnectedProvider = {
        providerID: preset.providerID,
        key,
        baseURL: resolvedBaseURL,
        models: mappedModels,
      };
      if (dynamic) connected.name = preset.name;
      return { kind: 'connected' as const, entry: connected };
    } catch (error) {
      return {
        kind: 'failed' as const,
        entry: {
          providerID: preset.providerID,
          error: error instanceof Error ? error.message : String(error),
          reason: 'error' as const,
        },
      };
    }
  }));

  const providers: VexonConnectedProvider[] = [];
  const failed: Array<{ providerID: string; error: string; reason?: VexonFailedReason }> = [];
  for (const outcome of outcomes) {
    if (outcome.kind === 'connected') providers.push(outcome.entry);
    else failed.push(outcome.entry);
  }

  return { status: 'connected', baseURL: verifiedBaseURL, providers, failed };
};

export const isVexonPresetId = (providerID: string): boolean =>
  VEXON_PROVIDER_PRESETS.some((preset) => preset.providerID === providerID)
  || DYNAMIC_VEXON_ID_RE.test(providerID);

export const refreshVexonProviderModels = async ({
  providerID,
  apiKey,
  readLayers = () => readConfigLayers(null),
  writeLayer = writeConfig,
  fetchImpl = fetch,
  timeoutMs = GATEWAY_TIMEOUT_MS,
}: {
  providerID: string;
  apiKey: string;
  readLayers?: () => OpenCodeConfigLayers;
  writeLayer?: typeof writeConfig;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<
  | { ok: true; models: VexonDiscoveredModel[] }
  | { ok: false; error: string }
> => {
  if (!isVexonPresetId(providerID)) return { ok: false, error: `Unknown provider preset: ${providerID}` };
  const key = apiKey.trim();
  if (!key) return { ok: false, error: 'The Vexon account has no stored key for this provider' };

  const knownPreset = VEXON_PROVIDER_PRESETS.find((entry) => entry.providerID === providerID);
  const dynamicMatch = knownPreset ? null : DYNAMIC_VEXON_ID_RE.exec(providerID);
  const baseURL = knownPreset?.baseURL ?? VEXON_GATEWAY_BASE_URL;
  const metadataProviderID = knownPreset?.metadataProviderID ?? dynamicMatch?.[1] ?? null;

  let models: VexonDiscoveredModel[];
  let resolvedBaseURL = baseURL;
  try {
    const discovered = await discoverProviderModelsWithFallback({
      preferredBaseURL: baseURL === VEXON_GATEWAY_BASE_URL ? undefined : baseURL,
      apiKey: key,
      metadataProviderID: metadataProviderID ?? undefined,
      fetchImpl,
      timeoutMs,
    });
    resolvedBaseURL = discovered.baseURL;
    if (discovered.models.length === 0) {
      return { ok: false, error: 'The Vexon gateway returned no models for this provider' };
    }
    models = discovered.models.map((model) => {
      const outputTokens = model.limit?.output ?? model.metadata?.limit?.output;
      const capabilities = model.capabilities ?? model.metadata?.capabilities;
      const limit: DiscoveredModelLimit = { context: VEXON_DEFAULT_CONTEXT_TOKENS };
      if (outputTokens) limit.output = outputTokens;
      const mapped: VexonDiscoveredModel = {
        id: model.id,
        name: model.metadata?.name ?? model.name,
        limit,
      };
      if (capabilities) mapped.capabilities = capabilities;
      return mapped;
    });
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }

  const written = writeVexonProviderConfig({
    providerID,
    providerName: knownPreset?.name,
    baseURL: resolvedBaseURL,
    models,
    readLayers,
    writeLayer,
  });
  if (!written.ok) return written;
  return { ok: true, models };
};

export const writeVexonProviderConfig = ({
  providerID,
  providerName,
  baseURL,
  models,
  readLayers = () => readConfigLayers(null),
  writeLayer = writeConfig,
}: {
  providerID: string;
  providerName?: string | undefined;
  baseURL?: string | undefined;
  models: readonly VexonDiscoveredModel[];
  readLayers?: () => OpenCodeConfigLayers;
  writeLayer?: typeof writeConfig;
}): { ok: true } | { ok: false; error: string } => {
  const knownPreset = VEXON_PROVIDER_PRESETS.find((entry) => entry.providerID === providerID);
  const dynamicMatch = !knownPreset ? DYNAMIC_VEXON_ID_RE.exec(providerID) : null;
  if (!knownPreset && !dynamicMatch) return { ok: false, error: `Unknown provider preset: ${providerID}` };

  const resolvedName = knownPreset?.name ?? providerName ?? `Vexon ${formatDynamicGroupTitle(dynamicMatch?.[1] ?? providerID)}`;
  const resolvedBaseURL = baseURL?.trim() || knownPreset?.baseURL || VEXON_GATEWAY_BASE_URL;

  const layers = readLayers();
  const userPath = layers.paths.userPath;
  const layerError = getLayerError(layers, userPath);
  if (layerError) return { ok: false, error: `The OpenCode config at ${userPath} could not be read: ${layerError.message}` };

  const config = structuredClone(layers.userConfig);
  writeSectionEntry(config, 'providers', providerID, {
    package: PRESET_PACKAGE,
    name: resolvedName,
    settings: { baseURL: resolvedBaseURL },
    models: Object.fromEntries(models.map((model) => {
      const outputLimit = model.limit?.output;
      const limit: DiscoveredModelLimit = { context: model.limit?.context ?? VEXON_DEFAULT_CONTEXT_TOKENS };
      if (outputLimit) limit.output = outputLimit;
      const entry: VexonConfigModelEntry = {
        modelID: model.id,
        name: model.name,
        limit,
      };
      if (model.capabilities) entry.capabilities = model.capabilities;
      if (model.cost && model.cost.length > 0) entry.cost = model.cost;
      return [model.id, entry];
    })),
  });
  writeLayer(config, userPath);
  return { ok: true };
};

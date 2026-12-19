import { z } from 'zod';
import {
  COPILOT_DECISIONS_MODEL,
  GEMINI_DECISIONS_API_URL,
  GEMINI_DECISIONS_MODEL,
  JEV_API_URL,
  JEV_MODEL,
  OPENROUTER_JEV_API_URL,
  OPENROUTER_JEV_MODEL,
  VERCEL_JEV_API_URL,
  VERCEL_JEV_MODEL,
  ZEN_CLIENT_ID,
  ZEN_JEV_API_URL,
  ZEN_JEV_MODEL,
  ZEN_JEV_PAID_MODEL,
} from './defaults.js';
import { readEnterprisePolicy } from '../enterprise-mode.js';
import type { EnterprisePolicyOptions } from '../enterprise-mode.js';
import type { CustomEndpoint } from './store.js';

export const CLASSIFIER_SOURCES = ['off', 'zen-promo', 'zen-key', 'openrouter', 'vercel', 'copilot', 'gemini', 'typesafe', 'custom'] as const;
export type ClassifierSource = typeof CLASSIFIER_SOURCES[number];
export interface ClassifierKeys {
  typesafeKey?: string | null;
  zenKey?: string | null;
  openrouterKey?: string | null;
  vercelKey?: string | null;
  geminiKey?: string | null;
  copilot?: { token: string; baseURL?: string | undefined; enterpriseUrl?: string | undefined } | null;
  customEndpoint?: CustomEndpoint | null;
}
export interface Classifier {
  selected: ClassifierSource;
  effective: Exclude<ClassifierSource, 'off'> | null;
  sources: { id: ClassifierSource; usable: boolean }[];
}
export interface ClassifierEndpoint {
  url: string;
  model: string;
  headers: Record<string, string>;
  format?: 'gemini' | 'decisions' | 'copilot';
}
const FALLBACK_ORDER: Exclude<ClassifierSource, 'off'>[] = ['typesafe', 'custom', 'openrouter', 'vercel', 'zen-key'];

const copilotAuthSchema = z.object({
  token: z.string().regex(/^[\x21-\x7e]{1,4000}$/),
  baseURL: z.string().trim().min(1).optional(),
  enterpriseUrl: z.string().trim().min(1).optional(),
});

export const validatedCopilotAuth = (input: ClassifierKeys['copilot']) => {
  const parsed = copilotAuthSchema.safeParse(input);
  if (!parsed.success) return null;
  try {
    let baseURL = parsed.data.baseURL;
    if (baseURL === undefined && parsed.data.enterpriseUrl !== undefined) {
      const domain = parsed.data.enterpriseUrl;
      const enterprise = new URL(domain.includes('://') ? domain : `https://${domain}`);
      if (enterprise.protocol !== 'https:' || enterprise.username || enterprise.password
        || enterprise.pathname !== '/' || enterprise.search || enterprise.hash) return null;
      baseURL = `https://copilot-api.${enterprise.host}`;
    }
    const url = new URL(baseURL ?? 'https://api.githubcopilot.com');
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
    if (url.username || url.password || url.search || url.hash) return null;
    return { token: parsed.data.token, baseURL: url.toString().replace(/\/+$/, '') };
  } catch {
    return null;
  }
};

export const parseCustomEndpointUrl = (input: string | null | undefined) => {
  const invalid = (message: string) => Object.assign(new Error(message), { status: 400 });
  let url;
  try {
    url = new URL(String(input ?? '').trim());
  } catch {
    throw invalid('Enter a full http:// or https:// URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw invalid('Only http:// and https:// URLs are supported');
  if (url.username || url.password) throw invalid('Put the key in the API key field, not in the URL');
  url.hash = '';
  return url.toString();
};

let warnedInvalidPin = false;
let warnedInvalidPinFormat = false;

export const readPinnedCustomEndpoint = (options?: EnterprisePolicyOptions): CustomEndpoint | null => {
  const pinned = readEnterprisePolicy(options).jev;
  if (!pinned) return null;
  let url;
  try {
    url = parseCustomEndpointUrl(pinned.url);
  } catch (error) {
    if (!warnedInvalidPin) console.warn('[routing] the pinned Jev endpoint is ignored:', error instanceof Error ? error.message : undefined);
    warnedInvalidPin = true;
    return null;
  }
  const model = pinned.model || JEV_MODEL;
  const endpoint: CustomEndpoint = pinned.apiKey ? { url, model, key: pinned.apiKey } : { url, model };
  if (pinned.format === 'decisions') {
    endpoint.format = 'decisions';
  } else if (pinned.format) {
    if (!warnedInvalidPinFormat) console.warn('[routing] the pinned Jev format is ignored:', pinned.format);
    warnedInvalidPinFormat = true;
  }
  return endpoint;
};

const LEGACY_SOURCES: ClassifierSource[] = ['zen-promo', 'zen-key', 'typesafe'];

export const resolveClassifier = ({ selected, typesafeKey, zenKey, openrouterKey, vercelKey, geminiKey, copilot, customEndpoint, zenPromotionActive }: ClassifierKeys & { selected: ClassifierSource | null; zenPromotionActive: boolean }): Classifier => {
  const chosen = selected ?? (typesafeKey ? 'typesafe' : 'off');
  const usable = {
    off: true,
    'zen-promo': Boolean(zenPromotionActive),
    'zen-key': Boolean(zenKey),
    openrouter: Boolean(openrouterKey),
    vercel: Boolean(vercelKey),
    copilot: validatedCopilotAuth(copilot) !== null,
    gemini: Boolean(geminiKey),
    typesafe: Boolean(typesafeKey),
    custom: Boolean(customEndpoint),
  };
  const effective = chosen === 'off'
    ? null
    : usable[chosen] ? chosen : FALLBACK_ORDER.find((source) => usable[source]) ?? null;
  return {
    selected: chosen,
    effective,
    sources: CLASSIFIER_SOURCES.map((id) => ({ id, usable: usable[id] })),
  };
};

export const legacyClassifier = (classifier: Classifier) => {
  const legacy = (source: ClassifierSource | null) => source === null || LEGACY_SOURCES.includes(source);
  if (!legacy(classifier.selected) || !legacy(classifier.effective)) return null;
  return { ...classifier, sources: classifier.sources.filter((source) => LEGACY_SOURCES.includes(source.id)) };
};

export const classifierEndpoint = (...args:
  | [source: 'custom', keys: ClassifierKeys & { customEndpoint: CustomEndpoint }]
  | [source: 'gemini', keys: ClassifierKeys & { geminiKey: string }]
  | [source: 'copilot', keys: ClassifierKeys & { copilot: NonNullable<ClassifierKeys['copilot']> }]
  | [source: Exclude<ClassifierSource, 'custom' | 'gemini' | 'copilot'>, keys: ClassifierKeys]
): ClassifierEndpoint => {
  const [source, keys] = args;
  if (source === 'custom') {
    const { customEndpoint } = keys;
    const headers: Record<string, string> = {};
    if (customEndpoint.key) headers.authorization = `Bearer ${customEndpoint.key}`;
    return customEndpoint.format
      ? { url: customEndpoint.url, model: customEndpoint.model, headers, format: customEndpoint.format }
      : { url: customEndpoint.url, model: customEndpoint.model, headers };
  }
  const { typesafeKey, zenKey, openrouterKey, vercelKey } = keys;
  if (source === 'typesafe') {
    return { url: JEV_API_URL, model: JEV_MODEL, headers: { authorization: `Bearer ${typesafeKey}` } };
  }
  if (source === 'openrouter') {
    return { url: OPENROUTER_JEV_API_URL, model: OPENROUTER_JEV_MODEL, headers: { authorization: `Bearer ${openrouterKey}` } };
  }
  if (source === 'vercel') {
    return { url: VERCEL_JEV_API_URL, model: VERCEL_JEV_MODEL, headers: { authorization: `Bearer ${vercelKey}` } };
  }
  if (source === 'gemini') {
    return { url: GEMINI_DECISIONS_API_URL, model: GEMINI_DECISIONS_MODEL, headers: { 'x-goog-api-key': keys.geminiKey }, format: 'gemini' };
  }
  if (source === 'copilot') {
    const copilot = validatedCopilotAuth(keys.copilot);
    if (!copilot) throw new Error('GitHub Copilot credentials are unavailable');
    return {
      url: `${copilot.baseURL}/v1/systemone`,
      model: COPILOT_DECISIONS_MODEL,
      headers: {
        authorization: `Bearer ${copilot.token}`,
        'user-agent': 'OpenChamber',
        'x-github-api-version': '2026-08-01',
        'x-initiator': 'agent',
      },
      format: 'copilot',
    };
  }
  if (source === 'zen-key') {
    return { url: ZEN_JEV_API_URL, model: ZEN_JEV_PAID_MODEL, headers: { authorization: `Bearer ${zenKey}`, 'x-opencode-client': ZEN_CLIENT_ID } };
  }
  return { url: ZEN_JEV_API_URL, model: ZEN_JEV_MODEL, headers: { 'x-opencode-client': ZEN_CLIENT_ID } };
};

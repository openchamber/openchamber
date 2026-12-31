import { binding } from '../../native.js';
import { readEnterprisePolicy } from '../enterprise-mode.js';
import * as defaults from './defaults.js';
import type * as API from '../../../contracts/lib/routing/classifier.js';
import type { CustomEndpoint } from './store.js';
export type { Classifier, ClassifierEndpoint, ClassifierKeys, ClassifierSource } from '../../../contracts/lib/routing/classifier.js';

export const CLASSIFIER_SOURCES: typeof API.CLASSIFIER_SOURCES =
  ['off', 'zen-promo', 'zen-key', 'openrouter', 'vercel', 'gemini', 'typesafe', 'custom'];
type Input = Parameters<typeof API.resolveClassifier>[0];
const classify = binding<(input: Input, sources: typeof CLASSIFIER_SOURCES) => API.Classifier>('routing.classifier');
const endpoint = binding<(source: string, keys: API.ClassifierKeys, names: typeof defaults) => API.ClassifierEndpoint>('routing.endpoint');
export const legacyClassifier = binding<typeof API.legacyClassifier>('routing.legacy');
export const resolveClassifier: typeof API.resolveClassifier = input => classify(input, CLASSIFIER_SOURCES);
export const classifierEndpoint: typeof API.classifierEndpoint = (...args) => endpoint(args[0], args[1], defaults);
const invalid = (message: string) => Object.assign(new Error(message), { status: 400 });
export const parseCustomEndpointUrl: typeof API.parseCustomEndpointUrl = input => {
  const url = URL.parse(String(input ?? '').trim());
  if (!url) throw invalid('Enter a full http:// or https:// URL');
  if (!['http:', 'https:'].includes(url.protocol)) throw invalid('Only http:// and https:// URLs are supported');
  if (url.username || url.password) throw invalid('Put the key in the API key field, not in the URL');
  url.hash = '';
  return url.toString();
};
const warned = new Set<string>();
function warnOnce(kind: string, detail: string | undefined) {
  if (!warned.has(kind)) console.warn(`[routing] the pinned Jev ${kind} is ignored:`, detail);
  warned.add(kind);
}
export const readPinnedCustomEndpoint: typeof API.readPinnedCustomEndpoint = options => {
  const { jev } = readEnterprisePolicy(options);
  if (!jev) return null;
  try {
    const result: CustomEndpoint = { url: parseCustomEndpointUrl(jev.url), model: jev.model || defaults.JEV_MODEL };
    if (jev.apiKey) result.key = jev.apiKey;
    if (jev.format === 'decisions') result.format = jev.format;
    else if (jev.format) warnOnce('format', jev.format);
    return result;
  } catch (error) {
    warnOnce('endpoint', error instanceof Error ? error.message : undefined);
    return null;
  }
};

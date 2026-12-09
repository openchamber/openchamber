import { z } from 'zod';

const MAX_PAIRING_HEADERS = 16;
const HEADER_NAME_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const HEADER_VALUE_PATTERN = /^[\t\x20-\x7e]+$/;

const FORBIDDEN_HEADER_NAMES = new Set([
  'host',
  'cookie',
  'origin',
  'referer',
  'content-length',
  'transfer-encoding',
  'connection',
  'upgrade',
  'authorization',
  'content-type',
  'accept',
]);

const isForbiddenHeaderName = (name: string): boolean => {
  const lower = name.toLowerCase();
  return FORBIDDEN_HEADER_NAMES.has(lower) || lower.startsWith('sec-') || lower.startsWith('proxy-');
};

const namesAreDistinct = (headers: Record<string, string>): boolean => {
  const names = Object.keys(headers).map((name) => name.toLowerCase());
  return new Set(names).size === names.length;
};

export const pairingHeadersSchema = z
  .record(
    z.string().min(1).max(128).regex(HEADER_NAME_PATTERN).refine((name) => !isForbiddenHeaderName(name)),
    z.string().trim().min(1).max(1024).regex(HEADER_VALUE_PATTERN),
  )
  .refine((headers) => Object.keys(headers).length <= MAX_PAIRING_HEADERS)
  .refine(namesAreDistinct)
  .transform((headers) => (Object.keys(headers).length > 0 ? headers : undefined))
  .optional();

export type PairingHeaderRefusal = 'invalid-headers' | 'insecure-origin' | 'single-address';

const PRIVATE_IPV4_PATTERN = /^(?:127\.\d+|10\.\d+|172\.(?:1[6-9]|2\d|3[01])|192\.168|169\.254|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.\d+\.\d+$/;

const isPrivateHostname = (hostname: string): boolean => {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return host === 'localhost'
    || host.endsWith('.localhost')
    || host.endsWith('.local')
    || host === '::1'
    || PRIVATE_IPV4_PATTERN.test(host)
    || /^f[cd][0-9a-f]{2}:/.test(host)
    || host.startsWith('fe80:');
};

type PairingRoute = { type: string; url?: string };

export const pairingHeaderOrigin = (
  routes: readonly PairingRoute[],
): { ok: true; origin: string } | { ok: false; refusal: Exclude<PairingHeaderRefusal, 'invalid-headers'> } => {
  const [route] = routes;
  if (routes.length !== 1 || (route.type !== 'lan' && route.type !== 'tunnel') || !route.url) {
    return { ok: false, refusal: 'single-address' };
  }
  const url = URL.parse(route.url.trim());
  if (url?.protocol === 'https:') return { ok: true, origin: url.origin };
  if (url?.protocol === 'http:' && isPrivateHostname(url.hostname)) return { ok: true, origin: url.origin };
  return { ok: false, refusal: url ? 'insecure-origin' : 'single-address' };
};

export const maskedPairingHeaderLines = (names: readonly string[]): string =>
  names.map((name) => `${name}: ••••••`).join('\n');

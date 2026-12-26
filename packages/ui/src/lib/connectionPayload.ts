import { z } from 'zod';
import { compressP256PublicJwk, decompressP256PublicJwk } from './p256Point';
import { pairingHeaderOrigin, pairingHeadersSchema, type PairingHeaderRefusal } from './pairingHeaders';

const MAX_PAIRING_PAYLOAD_LENGTH = 16_384;
const MAX_DATE_MS = 8_640_000_000_000_000;
const DEFAULT_RELAY_URL = 'wss://relay.openchamber.dev/ws';

type PairingDirectCandidate = {
  type: 'lan' | 'tunnel';
  url: string;
  priority?: number;
};

type PairingRelayCandidate = {
  type: 'relay';
  relayUrl: string;
  serverId: string;
  hostEncPubJwk: JsonWebKey;
  grant?: string;
  priority?: number;
};

export type PairingEndpointCandidate = PairingDirectCandidate | PairingRelayCandidate;

export type PairingConnectionPayload = {
  v: 2;
  pairingId: string;
  secret: string;
  label?: string;
  serverId?: string;
  fingerprint?: string;
  expiresAt?: string;
  candidates: PairingEndpointCandidate[];
  headers?: Record<string, string>;
};

export const linkedServerId = ({ serverId, candidates }: PairingConnectionPayload): string | undefined =>
  serverId ?? candidates.find((candidate): candidate is PairingRelayCandidate => candidate.type === 'relay')?.serverId;

const globalWithBuffer = globalThis as typeof globalThis & {
  Buffer?: {
    from: (value: string, encoding?: string) => { toString: (encoding: string) => string };
  };
};

const base64UrlEncode = (value: string): string => {
  if (globalWithBuffer.Buffer) {
    return globalWithBuffer.Buffer.from(value, 'utf8').toString('base64url');
  }
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.slice(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};

const base64UrlDecode = (value: string): string | null => {
  try {
    if (globalWithBuffer.Buffer) {
      return globalWithBuffer.Buffer.from(value, 'base64url').toString('utf8');
    }
    const padded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
};

const normalizeHttpUrl = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    parsed.hash = '';
    return parsed.toString().replace(/\/+$/g, '');
  } catch {
    return null;
  }
};

const normalizeWsUrl = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') return null;
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return null;
  }
};

const isNonEmptyString = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

const normalizeEcPublicJwk = (value: unknown): JsonWebKey | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const jwk = value as Record<string, unknown>;
  if (jwk.kty !== 'EC' || jwk.crv !== 'P-256') return null;
  if (!isNonEmptyString(jwk.x) || !isNonEmptyString(jwk.y)) return null;
  return { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y };
};

const normalizePriority = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

export const normalizePairingCandidate = (value: unknown): PairingEndpointCandidate | null => {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const priority = normalizePriority(record.priority);

  if (record.type === 'lan' || record.type === 'tunnel') {
    const url = normalizeHttpUrl(record.url);
    if (!url) return null;
    return priority === undefined ? { type: record.type, url } : { type: record.type, url, priority };
  }

  if (record.type === 'relay') {
    const relayUrl = normalizeWsUrl(record.relayUrl);
    if (!relayUrl) return null;
    const serverId = typeof record.serverId === 'string' ? record.serverId.trim() : '';
    if (!serverId) return null;
    const hostEncPubJwk = normalizeEcPublicJwk(record.hostEncPubJwk);
    if (!hostEncPubJwk) return null;
    const grant = typeof record.grant === 'string' && record.grant.trim() ? record.grant.trim() : undefined;
    return {
      type: 'relay',
      relayUrl,
      serverId,
      hostEncPubJwk,
      ...(grant ? { grant } : {}),
      ...(priority === undefined ? {} : { priority }),
    };
  }

  return null;
};

const isPairingCandidate = (candidate: PairingEndpointCandidate | null): candidate is PairingEndpointCandidate => Boolean(candidate);

const headerRefusalOf = (
  read: ReturnType<typeof pairingHeadersSchema.safeParse>,
  candidates: PairingEndpointCandidate[],
): PairingHeaderRefusal | null => {
  if (!read.success) return 'invalid-headers';
  if (!read.data) return null;
  const target = pairingHeaderOrigin(candidates);
  return target.ok ? null : target.refusal;
};

const normalizePairingPayload = (value: unknown): PairingConnectionPayload | null => {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (record.v !== 2) return null;
  const pairingId = typeof record.pairingId === 'string' ? record.pairingId.trim() : '';
  const secret = typeof record.secret === 'string' ? record.secret.trim() : '';
  if (!pairingId || !secret) return null;
  const candidates = Array.isArray(record.candidates)
    ? record.candidates.map(normalizePairingCandidate).filter(isPairingCandidate)
    : [];
  if (candidates.length === 0) return null;
  const headers = pairingHeadersSchema.safeParse(record.headers);
  if (headerRefusalOf(headers, candidates)) return null;
  const field = (key: 'expiresAt' | 'label' | 'fingerprint' | 'serverId') => {
    const value = record[key];
    return typeof value === 'string' ? value.trim() || undefined : undefined;
  };
  const expiresAt = field('expiresAt');
  if (expiresAt) {
    const expiresTime = Date.parse(expiresAt);
    if (!Number.isFinite(expiresTime) || expiresTime <= Date.now()) return null;
  }
  const payload: PairingConnectionPayload = { v: 2, pairingId, secret, candidates };
  const label = field('label');
  const serverId = field('serverId');
  const fingerprint = field('fingerprint');
  if (label) payload.label = label;
  if (serverId && /^[A-Za-z0-9_-]{43}$/.test(serverId)) payload.serverId = serverId;
  if (fingerprint) payload.fingerprint = fingerprint;
  if (expiresAt) payload.expiresAt = expiresAt;
  if (headers.data) payload.headers = headers.data;
  return payload;
};

export const buildPairingConnectionPayload = (input: Omit<PairingConnectionPayload, 'v'>): PairingConnectionPayload => {
  const payload: PairingConnectionPayload = { v: 2, pairingId: input.pairingId.trim(), secret: input.secret.trim(), candidates: input.candidates };
  const label = input.label?.trim();
  const fingerprint = input.fingerprint?.trim();
  const expiresAt = input.expiresAt?.trim();
  if (label) payload.label = label;
  if (input.serverId) payload.serverId = input.serverId;
  if (fingerprint) payload.fingerprint = fingerprint;
  if (expiresAt) payload.expiresAt = expiresAt;
  if (input.headers) payload.headers = input.headers;
  return payload;
};

const encodeCompactValue = (value: string): string => (
  encodeURIComponent(value).replace(/%3A/gi, ':').replace(/%2F/gi, '/').replace(/%7E/gi, '~').replace(/%21/gi, '!')
);

const encodeDirectCandidate = (url: string, priority: number | undefined): string => (
  priority === undefined ? url : `${priority}!${url}`
);

const PRIORITY_PATTERN = /^-?\d+(?:\.\d+)?$/;

const encodeRelayCandidate = (candidate: PairingRelayCandidate): string | null => {
  if (candidate.serverId.includes('~') || candidate.grant?.includes('~')) return null;
  const parts = [
    candidate.serverId,
    compressP256PublicJwk(candidate.hostEncPubJwk),
    candidate.priority === undefined ? '' : String(candidate.priority),
    candidate.grant ?? '',
    candidate.relayUrl === DEFAULT_RELAY_URL ? '' : candidate.relayUrl,
  ];
  while (parts.length > 2 && !parts[parts.length - 1]) parts.pop();
  return parts.join('~');
};

export const encodePairingConnectionPayload = (payload: PairingConnectionPayload): string => {
  const normalized = normalizePairingPayload(payload);
  if (!normalized) throw new Error('Invalid pairing connection payload');
  const params = new URLSearchParams();
  params.set('v', '2');
  params.set('p', base64UrlEncode(JSON.stringify(normalized)));
  return `openchamber://connect?${params.toString()}`;
};

export const encodeCompactPairingConnectionPayload = (payload: PairingConnectionPayload): string => {
  const normalized = normalizePairingPayload(payload);
  if (!normalized) throw new Error('Invalid pairing connection payload');
  if (normalized.serverId || normalized.headers) return encodePairingConnectionPayload(normalized);
  const entries: Array<[string, string]> = [
    ['v', '3'],
    ['i', normalized.pairingId],
    ['s', normalized.secret],
  ];
  if (normalized.label) entries.push(['n', normalized.label]);
  if (normalized.fingerprint) entries.push(['f', normalized.fingerprint]);
  if (normalized.expiresAt) {
    const ms = Date.parse(normalized.expiresAt);
    if (Number.isFinite(ms)) entries.push(['e', Math.floor(ms).toString(36)]);
  }
  for (const candidate of normalized.candidates) {
    if (candidate.type === 'lan') entries.push(['l', encodeDirectCandidate(candidate.url, candidate.priority)]);
    else if (candidate.type === 'tunnel') entries.push(['t', encodeDirectCandidate(candidate.url, candidate.priority)]);
    else if (candidate.type === 'relay') {
      const encodedRelay = encodeRelayCandidate(candidate);
      if (encodedRelay === null) return encodePairingConnectionPayload(normalized);
      entries.push(['r', encodedRelay]);
    }
  }
  return `openchamber://connect?${entries.map(([k, v]) => `${k}=${encodeCompactValue(v)}`).join('&')}`;
};

const stripTransferNoise = (value: string): string => value.replace(/[\s\p{Cc}\p{Cf}]+/gu, '');

const trimTransferNoise = (value: string): string => value.replace(/^[\s\p{Cc}\p{Cf}]+|[\s\p{Cc}\p{Cf}]+$/gu, '');

const parseDirectCandidate = (type: 'lan' | 'tunnel', raw: string): PairingDirectCandidate | null => {
  const cleaned = stripTransferNoise(raw);
  const bang = cleaned.indexOf('!');
  const hasPriority = bang > 0 && PRIORITY_PATTERN.test(cleaned.slice(0, bang));
  const priority = hasPriority ? Number(cleaned.slice(0, bang)) : undefined;
  const url = normalizeHttpUrl(hasPriority ? cleaned.slice(bang + 1) : cleaned);
  if (!url) return null;
  return priority === undefined ? { type, url } : { type, url, priority };
};

const parseRelayCandidate = (raw: string): PairingRelayCandidate | null => {
  const parts = stripTransferNoise(raw).split('~');
  if (parts.length < 2) return null;
  const [serverId, encodedKey, rawPriority = '', grant = ''] = parts;
  const rawRelayUrl = parts.length > 4 ? parts.slice(4).join('~') : '';
  if (!serverId || !encodedKey) return null;
  const relayUrl = normalizeWsUrl(rawRelayUrl || DEFAULT_RELAY_URL);
  const hostEncPubJwk = decompressP256PublicJwk(encodedKey);
  if (!relayUrl || !hostEncPubJwk) return null;
  const priority = rawPriority ? (PRIORITY_PATTERN.test(rawPriority) ? Number(rawPriority) : Number.NaN) : undefined;
  if (priority !== undefined && !Number.isFinite(priority)) return null;
  const candidate: PairingRelayCandidate = { type: 'relay', relayUrl, serverId, hostEncPubJwk };
  if (grant) candidate.grant = grant;
  if (priority !== undefined) candidate.priority = priority;
  return candidate;
};

const parseCompactEntries = (entries: Iterable<[string, string]>): PairingConnectionPayload | null => {
  let pairingId = '';
  let secret = '';
  let label: string | undefined;
  let fingerprint: string | undefined;
  let expiresAt: string | undefined;
  const candidates: PairingEndpointCandidate[] = [];

  const seenSingletons = new Set<string>();
  for (const [key, rawValue] of entries) {
    if (key === 'v' || key === 'i' || key === 's' || key === 'n' || key === 'f' || key === 'e') {
      if (seenSingletons.has(key)) return null;
      seenSingletons.add(key);
    }
    if (key === 'v') continue;
    if (key === 'i') pairingId = stripTransferNoise(rawValue);
    else if (key === 's') secret = stripTransferNoise(rawValue);
    else if (key === 'n') label = trimTransferNoise(rawValue) || undefined;
    else if (key === 'f') fingerprint = stripTransferNoise(rawValue) || undefined;
    else if (key === 'e') {
      const cleaned = stripTransferNoise(rawValue);
      if (!/^[0-9a-z]+$/i.test(cleaned)) return null;
      const ms = Number.parseInt(cleaned, 36);
      if (!Number.isFinite(ms) || ms <= 0 || ms > MAX_DATE_MS) return null;
      expiresAt = new Date(ms).toISOString();
    } else if (key === 'l' || key === 't') {
      const candidate = parseDirectCandidate(key === 'l' ? 'lan' : 'tunnel', rawValue);
      if (!candidate) return null;
      candidates.push(candidate);
    } else if (key === 'r') {
      const candidate = parseRelayCandidate(rawValue);
      if (!candidate) return null;
      candidates.push(candidate);
    } else {
      return null;
    }
  }

  const raw: PairingConnectionPayload = { v: 2, pairingId, secret, candidates };
  if (label) raw.label = label;
  if (fingerprint) raw.fingerprint = fingerprint;
  if (expiresAt) raw.expiresAt = expiresAt;
  return normalizePairingPayload(raw);
};

export const parsePairingConnectionPayload = (value: string): PairingConnectionPayload | null => {
  const trimmed = trimTransferNoise(value);
  if (!trimmed || trimmed.length > MAX_PAIRING_PAYLOAD_LENGTH) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'openchamber:' || url.hostname !== 'connect') return null;
    const version = stripTransferNoise(url.searchParams.get('v') || '');
    if (version === '3') return parseCompactEntries(url.searchParams.entries());
    if (version !== '2') return null;
    const encoded = stripTransferNoise(url.searchParams.get('p') || '');
    if (!encoded || encoded.length > MAX_PAIRING_PAYLOAD_LENGTH) return null;
    const decoded = base64UrlDecode(encoded);
    if (!decoded || decoded.length > MAX_PAIRING_PAYLOAD_LENGTH) return null;
    return normalizePairingPayload(JSON.parse(decoded) as unknown);
  } catch {
    return null;
  }
};

const safeDecodeParam = (value: string): string | null => {
  try {
    return decodeURIComponent(value.replace(/\+/g, '%20'));
  } catch {
    return null;
  }
};

export const parsePairingConnectionPayloadString = (value: string): PairingConnectionPayload | null => {
  const trimmed = trimTransferNoise(value);
  if (!trimmed || trimmed.length > MAX_PAIRING_PAYLOAD_LENGTH) return null;
  const question = trimmed.indexOf('?');
  if (question === -1 || !/^openchamber:\/\/connect\/?$/i.test(trimmed.slice(0, question))) return null;
  let version: string | null = null;
  let encoded: string | null = null;
  const rawEntries: Array<[string, string]> = [];
  for (const part of trimmed.slice(question + 1).split('&')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq);
    const raw = part.slice(eq + 1);
    rawEntries.push([key, raw]);
    if (key === 'v') version = stripTransferNoise(raw);
    else if (key === 'p') encoded = stripTransferNoise(raw);
  }
  if (version === '3') {
    const decodedEntries: Array<[string, string]> = [];
    for (const [key, raw] of rawEntries) {
      const decoded = safeDecodeParam(raw);
      if (decoded === null) return null;
      decodedEntries.push([key.replace(/[\r\n\t]+/g, ''), decoded]);
    }
    return parseCompactEntries(decodedEntries);
  }
  if (version !== '2' || !encoded || encoded.length > MAX_PAIRING_PAYLOAD_LENGTH) return null;
  const decoded = base64UrlDecode(encoded);
  if (!decoded || decoded.length > MAX_PAIRING_PAYLOAD_LENGTH) return null;
  try {
    return normalizePairingPayload(JSON.parse(decoded) as unknown);
  } catch {
    return null;
  }
};

const linkHeaderPartsSchema = z.object({
  headers: z.unknown(),
  candidates: z.array(z.unknown()).catch([]),
});

export const pairingLinkHeaderRefusal = (value: string): PairingHeaderRefusal | null => {
  const url = URL.parse(trimTransferNoise(value));
  if (url?.protocol !== 'openchamber:' || url.hostname !== 'connect' || stripTransferNoise(url.searchParams.get('v') || '') !== '2') return null;
  const decoded = base64UrlDecode(stripTransferNoise(url.searchParams.get('p') || ''));
  try {
    const parts = linkHeaderPartsSchema.safeParse(JSON.parse(decoded || 'null'));
    if (!parts.success) return null;
    const candidates = parts.data.candidates.map(normalizePairingCandidate).filter(isPairingCandidate);
    return headerRefusalOf(pairingHeadersSchema.safeParse(parts.data.headers), candidates);
  } catch {
    return null;
  }
};

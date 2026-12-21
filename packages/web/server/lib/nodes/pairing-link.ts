import { z } from 'zod';

const MAX_LINK_LENGTH = 16_384;
const DEFAULT_RELAY_URL = 'wss://relay.openchamber.dev/ws';

export interface PairingRelay {
  relayUrl: string;
  serverId: string;
  hostEncPubJwk: { kty: 'EC'; crv: 'P-256'; x: string; y: string };
}

export interface PairingLink {
  pairingId: string;
  secret: string;
  label: string | null;
  serverId?: string;
  directUrls: string[];
  relayServerIds: string[];
  relays: PairingRelay[];
}

const P256_P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn;
const P256_B = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604bn;
const P256_SQRT_EXP = (P256_P + 1n) >> 2n;

const mod = (value: bigint) => ((value % P256_P) + P256_P) % P256_P;

const modPow = (base: bigint, exponent: bigint) => {
  let result = 1n;
  let current = mod(base);
  let remaining = exponent;
  while (remaining > 0n) {
    if ((remaining & 1n) === 1n) result = (result * current) % P256_P;
    current = (current * current) % P256_P;
    remaining >>= 1n;
  }
  return result;
};

const bigIntOf = (bytes: Uint8Array) => bytes.reduce((value, byte) => (value << 8n) | BigInt(byte), 0n);

const bytesOf32 = (value: bigint) => {
  const bytes = Buffer.alloc(32);
  let remaining = value;
  for (let index = 31; index >= 0; index -= 1) {
    bytes[index] = Number(remaining & 0xffn);
    remaining >>= 8n;
  }
  return bytes;
};

const BASE64URL = /^[A-Za-z0-9_-]+$/;

export const decompressP256PublicJwk = (encoded: string): PairingRelay['hostEncPubJwk'] | null => {
  if (encoded.startsWith('u.')) {
    const [, x, y, ...rest] = encoded.split('.');
    return x && y && rest.length === 0 ? { kty: 'EC', crv: 'P-256', x, y } : null;
  }
  if (!BASE64URL.test(encoded)) return null;
  const bytes = Buffer.from(encoded, 'base64url');
  const prefix = bytes[0];
  if (bytes.length !== 33 || (prefix !== 0x02 && prefix !== 0x03)) return null;
  const xBytes = bytes.subarray(1);
  const x = bigIntOf(xBytes);
  if (x >= P256_P) return null;
  const ySquared = mod(mod(x * x * x) - 3n * x + P256_B);
  let y = modPow(ySquared, P256_SQRT_EXP);
  if (mod(y * y) !== ySquared) return null;
  if (((y & 1n) === 1n) !== (prefix === 0x03)) y = P256_P - y;
  return { kty: 'EC', crv: 'P-256', x: Buffer.from(xBytes).toString('base64url'), y: bytesOf32(y).toString('base64url') };
};

const wsUrl = (value: string) => {
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') return null;
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return null;
  }
};

const httpUrl = (value: string) => {
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
};

const relayKeySchema = z.object({ kty: z.literal('EC'), crv: z.literal('P-256'), x: z.string().min(1), y: z.string().min(1) });
const candidateSchema = z.object({
  type: z.string(),
  url: z.string().optional(),
  serverId: z.string().optional(),
  relayUrl: z.string().optional(),
  hostEncPubJwk: z.unknown().optional(),
  priority: z.number().optional(),
});

const payloadSchema = z.object({
  v: z.literal(2),
  pairingId: z.string().trim().min(1),
  secret: z.string().trim().min(1),
  label: z.string().optional(),
  serverId: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional(),
  expiresAt: z.string().optional(),
  candidates: z.array(candidateSchema),
});

type Candidate = { kind: 'direct'; url: string; priority: number } | { kind: 'relay'; serverId: string; relay: PairingRelay | null; priority: number };

const relayOf = (serverId: string, relayUrl: string, key: PairingRelay['hostEncPubJwk'] | null): PairingRelay | null => {
  const url = wsUrl(relayUrl);
  return url && key ? { relayUrl: url, serverId, hostEncPubJwk: { kty: key.kty, crv: key.crv, x: key.x, y: key.y } } : null;
};

const stripNoise = (value: string) => value.replace(/[\s\p{Cc}\p{Cf}]+/gu, '');

const assemble = (pairingId: string, secret: string, label: string | null, expiresAt: number | null, candidates: Candidate[], serverId?: string): PairingLink | null => {
  if (!pairingId || !secret) return null;
  if (expiresAt !== null && expiresAt <= Date.now()) return null;
  const ordered = candidates.map((candidate, index) => ({ candidate, index })).sort((a, b) => a.candidate.priority - b.candidate.priority || a.index - b.index).map(({ candidate }) => candidate);
  return {
    pairingId,
    secret,
    label,
    ...(serverId && { serverId }),
    directUrls: [...new Set(ordered.flatMap((candidate) => (candidate.kind === 'direct' ? [candidate.url] : [])))],
    relayServerIds: [...new Set(ordered.flatMap((candidate) => (candidate.kind === 'relay' ? [candidate.serverId] : [])))],
    relays: ordered.flatMap((candidate) => (candidate.kind === 'relay' && candidate.relay ? [candidate.relay] : [])).slice(0, 1),
  };
};

const fromJson = (encoded: string) => {
  const parsed = payloadSchema.safeParse(JSON.parse(Buffer.from(stripNoise(encoded), 'base64url').toString('utf8')));
  if (!parsed.success) return null;
  const candidates = parsed.data.candidates.flatMap((candidate): Candidate[] => {
    const priority = candidate.priority ?? 50;
    if ((candidate.type === 'lan' || candidate.type === 'tunnel') && candidate.url) {
      const url = httpUrl(candidate.url);
      return url ? [{ kind: 'direct', url, priority }] : [];
    }
    const serverId = candidate.serverId?.trim();
    if (candidate.type === 'relay' && serverId) {
      const key = relayKeySchema.safeParse(candidate.hostEncPubJwk);
      return [{ kind: 'relay', serverId, relay: relayOf(serverId, candidate.relayUrl ?? '', key.success ? key.data : null), priority }];
    }
    return [];
  });
  const expiresAt = parsed.data.expiresAt ? Date.parse(parsed.data.expiresAt) : null;
  return assemble(parsed.data.pairingId, parsed.data.secret, parsed.data.label?.trim() || null, Number.isFinite(expiresAt) ? expiresAt : null, candidates, parsed.data.serverId);
};

const directEntry = (raw: string, fallbackPriority: number): Candidate | null => {
  const cleaned = stripNoise(raw);
  const bang = cleaned.indexOf('!');
  const hasPriority = bang > 0 && /^-?\d+(?:\.\d+)?$/.test(cleaned.slice(0, bang));
  const url = httpUrl(hasPriority ? cleaned.slice(bang + 1) : cleaned);
  return url ? { kind: 'direct', url, priority: hasPriority ? Number(cleaned.slice(0, bang)) : fallbackPriority } : null;
};

const fromCompact = (entries: [string, string][]) => {
  let pairingId = '';
  let secret = '';
  let label: string | null = null;
  let expiresAt: number | null = null;
  const candidates: Candidate[] = [];
  for (const [key, value] of entries) {
    if (key === 'i') pairingId = stripNoise(value);
    else if (key === 's') secret = stripNoise(value);
    else if (key === 'n') label = value.trim() || null;
    else if (key === 'e') expiresAt = Number.parseInt(stripNoise(value), 36);
    else if (key === 'l' || key === 't') {
      const candidate = directEntry(value, key === 'l' ? 10 : 20);
      if (candidate) candidates.push(candidate);
    } else if (key === 'r') {
      const [serverId = '', encodedKey = '', priority = '', , ...relayUrl] = stripNoise(value).split('~');
      const key = decompressP256PublicJwk(encodedKey);
      if (serverId) candidates.push({ kind: 'relay', serverId, relay: relayOf(serverId, relayUrl.join('~') || DEFAULT_RELAY_URL, key), priority: priority ? Number(priority) || 30 : 30 });
    }
  }
  return assemble(pairingId, secret, label, expiresAt !== null && Number.isFinite(expiresAt) ? expiresAt : null, candidates);
};

export const parsePairingLink = (value: string): PairingLink | null => {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_LINK_LENGTH) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'openchamber:' || url.hostname !== 'connect') return null;
    const version = stripNoise(url.searchParams.get('v') ?? '');
    if (version === '3') return fromCompact([...url.searchParams.entries()]);
    if (version === '2') return fromJson(url.searchParams.get('p') ?? '');
    return null;
  } catch {
    return null;
  }
};

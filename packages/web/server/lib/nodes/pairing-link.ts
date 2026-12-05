import { z } from 'zod';

const MAX_LINK_LENGTH = 16_384;

export interface PairingLink {
  pairingId: string;
  secret: string;
  label: string | null;
  directUrls: string[];
  relayServerIds: string[];
}

const httpUrl = (value: string) => {
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
};

const candidateSchema = z.object({ type: z.string(), url: z.string().optional(), serverId: z.string().optional(), priority: z.number().optional() });

const payloadSchema = z.object({
  v: z.literal(2),
  pairingId: z.string().trim().min(1),
  secret: z.string().trim().min(1),
  label: z.string().optional(),
  expiresAt: z.string().optional(),
  candidates: z.array(candidateSchema),
});

type Candidate = { kind: 'direct'; url: string; priority: number } | { kind: 'relay'; serverId: string; priority: number };

const stripNoise = (value: string) => value.replace(/[\s\p{Cc}\p{Cf}]+/gu, '');

const assemble = (pairingId: string, secret: string, label: string | null, expiresAt: number | null, candidates: Candidate[]): PairingLink | null => {
  if (!pairingId || !secret) return null;
  if (expiresAt !== null && expiresAt <= Date.now()) return null;
  const ordered = candidates.map((candidate, index) => ({ candidate, index })).sort((a, b) => a.candidate.priority - b.candidate.priority || a.index - b.index).map(({ candidate }) => candidate);
  return {
    pairingId,
    secret,
    label,
    directUrls: [...new Set(ordered.flatMap((candidate) => (candidate.kind === 'direct' ? [candidate.url] : [])))],
    relayServerIds: [...new Set(ordered.flatMap((candidate) => (candidate.kind === 'relay' ? [candidate.serverId] : [])))],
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
    if (candidate.type === 'relay' && candidate.serverId?.trim()) return [{ kind: 'relay', serverId: candidate.serverId.trim(), priority }];
    return [];
  });
  const expiresAt = parsed.data.expiresAt ? Date.parse(parsed.data.expiresAt) : null;
  return assemble(parsed.data.pairingId, parsed.data.secret, parsed.data.label?.trim() || null, Number.isFinite(expiresAt) ? expiresAt : null, candidates);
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
      const [serverId = '', , priority = ''] = stripNoise(value).split('~');
      if (serverId) candidates.push({ kind: 'relay', serverId, priority: priority ? Number(priority) || 30 : 30 });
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

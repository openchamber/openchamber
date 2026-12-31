import { ECDH } from 'node:crypto';
import { z } from 'zod';
import { binding } from '../../native.js';
import type { PairingLink, PairingRelay } from '../../../contracts/lib/nodes/pairing-link.js';
export type { PairingLink, PairingRelay };

type Key = PairingRelay['hostEncPubJwk'];
type Route = { priority: number } & ({ url: string } | { serverId: string; relay: PairingRelay | null });
type Details = Pick<PairingLink, 'label' | 'pairingId' | 'serverId' | 'secret'>;
const assemble = binding<(info: Details, ordered: Route[], expiry: number, now: number) => PairingLink | null>('spaces.pairingRoutes');
const clean = (data: string) => data.replace(/[\s\p{Cc}\p{Cf}]+/gu, '');
const publicKey = z.object({ kty: z.literal('EC'), crv: z.literal('P-256'), x: z.string().min(1), y: z.string().min(1) });
const optional = z.string().optional();
const required = z.string().trim().min(1);
const payload = z.object({
  v: z.literal(2), pairingId: required, secret: required, label: optional, expiresAt: optional,
  serverId: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional(),
  candidates: z.array(z.object({ type: z.string(), url: optional, relayUrl: optional, serverId: optional,
    priority: z.number().optional(), hostEncPubJwk: z.unknown().optional() })),
});

export function decompressP256PublicJwk(encoded: string): Key | null {
  if (encoded.startsWith('u.')) {
    const [, x, y, ...extra] = encoded.split('.');
    return x && y && !extra.length ? { kty: 'EC', crv: 'P-256', x, y } : null;
  }
  if (!/^[\w-]+$/.test(encoded)) return null;
  const data = Buffer.from(encoded, 'base64url');
  if (data.length !== 33 || (data[0] !== 2 && data[0] !== 3)) return null;
  try {
    const point = ECDH.convertKey(data, 'prime256v1');
    if (!Buffer.isBuffer(point)) return null;
    return { kty: 'EC', crv: 'P-256', x: point.toString('base64url', 1, 33), y: point.toString('base64url', 33) };
  } catch { return null; }
}
export function parsePairingLink(value: string): PairingLink | null {
  const text = value.trim();
  if (!text || text.length > 16384 || !URL.canParse(text)) return null;
  const { protocol, hostname, searchParams } = new URL(text);
  if (protocol !== 'openchamber:' || hostname !== 'connect') return null;
  const version = clean(searchParams.get('v') ?? '');
  const info: Details = { pairingId: '', secret: '', label: null };
  const routes: Route[] = [];
  let expires = Infinity;
  function direct(raw: string, priority: number) {
    if (!URL.canParse(raw.trim())) return;
    const url = new URL(raw.trim());
    if (url.protocol === 'http:' || url.protocol === 'https:') routes.push({ url: url.origin, priority });
  }
  function relay(serverId: string, raw: string, key: Key | null, priority: number) {
    if (!serverId) return;
    const url = URL.canParse(raw.trim()) ? new URL(raw.trim()) : null;
    if (url) url.hash = '';
    const valid = url && (url.protocol === 'ws:' || url.protocol === 'wss:');
    routes.push({ priority, serverId, relay: valid && key ? { serverId, relayUrl: url.href, hostEncPubJwk: key } : null });
  }
  if (version === '2') {
    const raw = Buffer.from(clean(searchParams.get('p') ?? ''), 'base64url');
    let data: z.output<typeof payload>;
    try { data = payload.parse(JSON.parse(raw.toString())); } catch { return null; }
    info.pairingId = data.pairingId;
    info.secret = data.secret;
    info.label = data.label?.trim() || null;
    if (data.serverId) info.serverId = data.serverId;
    if (data.expiresAt) expires = Date.parse(data.expiresAt);
    for (const item of data.candidates) {
      const priority = item.priority ?? 50;
      if (item.type === 'lan' || item.type === 'tunnel') direct(item.url ?? '', priority);
      if (item.type === 'relay') relay(item.serverId?.trim() ?? '', item.relayUrl ?? '',
        publicKey.safeParse(item.hostEncPubJwk).data ?? null, priority);
    }
  } else if (version === '3') {
    for (const [field, raw] of searchParams) {
      const part = clean(raw);
      if (field === 'i') info.pairingId = part;
      if (field === 's') info.secret = part;
      if (field === 'n') info.label = raw.trim() || null;
      if (field === 'e') expires = Number.parseInt(part, 36);
      if (field === 'l' || field === 't') {
        const prefix = /^(-?\d+(?:\.\d+)?)!/.exec(part);
        direct(part.slice(prefix?.[0].length ?? 0), prefix ? Number(prefix[1]) : field === 'l' ? 10 : 20);
      }
      if (field === 'r') {
        const [id, encoded, weight, , ...rest] = part.split('~');
        relay(id ?? '', rest.join('~') || 'wss://relay.openchamber.dev/ws', decompressP256PublicJwk(encoded ?? ''), Number(weight) || 30);
      }
    }
  } else return null;
  return assemble(info, routes.sort((a, b) => a.priority - b.priority), Number.isFinite(expires) ? expires : Infinity, Date.now());
}

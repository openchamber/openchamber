import { z } from 'zod';
import { binding } from '../../native.js';
import { normalizeRelayUrl, pinnedRelayUrl } from '../../relay-url.js';
import { isEnterpriseMode } from '../enterprise-mode.js';
import { canonicalPublicJwkString, deriveServerId, getOrCreateRelaySigningKeypair, signRelayMessage } from '../relay/signing-key.js';
import type * as Relay from '../../../contracts/lib/share-pages/relay-client.js';
import type { JsonValue } from './contracts.js';

export const isSharingAvailable = () => !isEnterpriseMode() || pinnedRelayUrl() !== null;
export function relayHttpBase(value: string) {
  const url = new URL(value);
  url.protocol = url.protocol === 'ws:' ? 'http:' : 'https:';
  url.pathname = url.pathname.replace(/\/ws\/?$/, '').replace(/\/+$/, '');
  url.hash = url.search = '';
  return url.href.replace(/\/+$/, '');
}
export const resolveShareRelayBase: typeof Relay.resolveShareRelayBase = settings =>
  relayHttpBase(pinnedRelayUrl() ?? normalizeRelayUrl(settings?.privateRelay?.relayUrl));
export function isRelayBaseAllowed(base: string) {
  if (!isEnterpriseMode()) return true;
  const pinned = pinnedRelayUrl();
  return pinned !== null && relayHttpBase(pinned) === base;
}
export const createRelayShareSigner: typeof Relay.createRelayShareSigner = ({ crypto, relayKeyStore }) => {
  let cached: Relay.ShareSigner | undefined;
  let generation = -1;
  return async () => {
    const current = relayKeyStore.generation();
    if (cached && generation === current) return cached;
    const { privateKey, publicJwk } = await getOrCreateRelaySigningKeypair({ crypto, relayKeyStore });
    cached = {
      serverId: deriveServerId({ crypto }, publicJwk),
      pk: Buffer.from(canonicalPublicJwkString(publicJwk)).toString('base64url'),
      bodyHash: bytes => crypto.createHash('sha256').update(bytes).digest('base64url'),
      sign: message => signRelayMessage({ crypto }, privateKey, message),
    };
    generation = current;
    return cached;
  };
};
class ShareRelayError extends Error {
  status: number;
  constructor(status: number, detail = '') {
    super(`The relay answered ${status}${detail}`);
    this.name = 'ShareRelayError';
    this.status = status;
  }
}
const status = z.enum(['open', 'locked', 'answered', 'expired', 'cancelled', 'missing']);
const answeredAt = z.number().nullish();
const state = z.object({
  id: z.string(), status: status.or(z.literal('unavailable')), opens: z.number().array().optional(),
  answer: z.string().nullish(), answeredAt, closed: z.boolean().optional(),
});
const states = z.object({ states: z.unknown().array() });
const viewer = z.object({
  status, kind: z.string().optional(), wantsAnswer: z.boolean().optional(), expiresAt: z.number().optional(),
  answeredAt, attemptsLeft: z.number().optional(), error: z.string().optional(),
});
const json = (value: JsonValue) => Buffer.from(JSON.stringify(value));
export const createShareRelayClient: typeof Relay.createShareRelayClient = ({
  getSigner, fetchImpl = (...args) => fetch(...args), now = Date.now,
}) => {
  async function send(base: string, route: string, body: Buffer<ArrayBuffer>, timeout = 30000, meta = ''): Promise<JsonValue> {
    const signer = await getSigner();
    const url = new URL(base + route);
    const ts = now();
    const signature = signer.sign(`${ts}.share.${signer.serverId}.POST.${url.pathname}.${signer.bodyHash(body)}.${meta}`);
    const headers = {
      'content-type': meta ? 'application/octet-stream' : 'application/json',
      'x-openchamber-ts': String(ts), 'x-openchamber-sig': signature, 'x-openchamber-pk': signer.pk,
    };
    if (meta) Object.assign(headers, { 'x-openchamber-share': meta });
    const response = await fetchImpl(url, { method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(timeout) });
    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 200);
      throw new ShareRelayError(response.status, detail && `: ${detail}`);
    }
    return response.json();
  }
  return {
    create: (base, blob, { kind, wantsAnswer, expiresAt, authHash }) =>
      send(base, '/p', Buffer.from(blob), 300000, json({ kind, wantsAnswer, expiresAt, authHash }).toString('base64url')),
    async states(base, ids) {
      const result: Relay.ShareState[] = [];
      for (let i = 0; i < ids.length; i += 50) {
        const batch = states.safeParse(await send(base, '/p/states', json({ ids: ids.slice(i, i + 50) })));
        for (const raw of batch.data?.states ?? []) {
          const parsed = state.safeParse(raw);
          if (parsed.success) result.push(parsed.data);
        }
      }
      return result;
    },
    async close(base, id) {
      return state.safeParse(await send(base, `/p/${encodeURIComponent(id)}/close`, json({}))).data ?? null;
    },
    publish: (base, blob, input) =>
      send(base, '/w', Buffer.from(blob), 300000, json({ ...input, kind: 'walkthrough', wantsAnswer: false }).toString('base64url')),
    update: (base, id, blob) => send(base, `/w/${encodeURIComponent(id)}`, Buffer.from(blob), 300000),
  };
};
type Route = 'status' | 'open' | 'answer';
const accepts = binding<(route: Route, status: number) => boolean>('account.viewerStatus');
async function read(response: Response, route: Route) {
  const httpStatus = response.status;
  if (!accepts(route, httpStatus)) throw new ShareRelayError(httpStatus);
  const parsed = viewer.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new ShareRelayError(httpStatus, ' without a share state');
  return { ok: response.ok, httpStatus, state: parsed.data };
}
export const createShareViewerClient: typeof Relay.createShareViewerClient = ({ fetchImpl = (...args: Parameters<typeof fetch>) => fetch(...args) } = {}) => {
  function request(base: string, id: string, route: Route, value?: JsonValue) {
    const init: RequestInit = {};
    if (value) {
      init.method = 'POST';
      init.headers = { 'content-type': 'application/json' };
      init.body = JSON.stringify(value);
    }
    return fetchImpl(`${base}/p/${encodeURIComponent(id)}/${route}`, { ...init, redirect: 'error', signal: AbortSignal.timeout(30000) });
  }
  return {
    status: async (base, id) => read(await request(base, id, 'status'), 'status'),
    async open(base, id, auth) {
      const response = await request(base, id, 'open', { auth });
      if (response.status !== 200) return { ...await read(response, 'open'), ok: false };
      return { ok: true, httpStatus: 200, state: null, blob: new Uint8Array(await response.arrayBuffer()) };
    },
    answer: async (base, id, auth, answer) => read(await request(base, id, 'answer', { auth, answer }), 'answer'),
  };
};

import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http';
import { addAbortSignal, Readable } from 'node:stream';
import { z } from 'zod';
import { binding } from '../../../native.js';
import { isEnterpriseMode } from '../../enterprise-mode.js';
import { DELTA_HOLD_HEADER, DELTA_HOLD_VISIBLE } from '../../event-stream/delta-hold.js';
import { openRelayWire } from '../../relay/relay-wire.js';
import { pinnedRelayUrl } from '../../relay/service.js';
import { createRelayTunnelClient, RelayClientCloseCode } from '../../relay/tunnel-client.js';
import { failureMessage, NodeError } from '../errors.js';
import { nodeRequestSignal } from '../transport.js';
import { openRelayUpstream } from '../upstream-socket.js';
import type { RelayRoute } from '../registry.js';
import type * as API from '../../../../contracts/lib/nodes/routes/relay.js';
import type { RouteConnection, StreamRequest } from '../../../../contracts/lib/nodes/transport.js';
import type { RelayTunnelClient } from '../../../../contracts/lib/relay/tunnel-client.js';
export type * from '../../../../contracts/lib/nodes/routes/relay.js';

type Tunnel = { key: string; client: RelayTunnelClient; users: number; parkedAt: number | null; idle?: NodeJS.Timeout };
const advance = binding<(tunnel: Tunnel, event: 'acquire' | 'release' | 'terminal' | 'connected' | 'wake', now?: number, holdMs?: number) => boolean>('spaces.relayUse');
const local = new Set(['host', 'connection', 'keep-alive', 'content-length', 'transfer-encoding', 'upgrade']);
const urlToken = z.object({ token: z.string().min(1) });
const keyOf = ({ relayUrl, serverId, hostEncPubJwk: { x, y } }: RelayRoute) => JSON.stringify([relayUrl, serverId, x, y]);
const denied = () => new NodeError('relay_not_allowed', "The administrator allows the relay only on the organization's own relay");

export const relayAllowedByPolicy = (url: string) => {
  if (!isEnterpriseMode()) return true;
  const pin = pinnedRelayUrl();
  return pin !== null && URL.canParse(pin) && URL.canParse(url) && new URL(pin).href === new URL(url).href;
};
function outgoing(headers: OutgoingHttpHeaders, path = '') {
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    const key = name.toLowerCase();
    if (value !== undefined && !local.has(key)) result[key] = Array.isArray(value) ? value.join(', ') : String(value);
  }
  if (path.split('?', 1)[0] === '/api/event') result[DELTA_HOLD_HEADER] = DELTA_HOLD_VISIBLE;
  return result;
}
function incoming(source: Headers) {
  const headers: IncomingHttpHeaders = Object.fromEntries(source);
  delete headers['set-cookie'];
  const cookies = source.getSetCookie();
  if (cookies.length) headers['set-cookie'] = cookies;
  return headers;
}
async function* chunks(stream: Readable) {
  for await (const chunk of stream) yield Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
}
const payload = (body: StreamRequest['body']) => body instanceof Readable ? chunks(body) : body ?? null;
function failure<Failure>(error: Failure, client: RelayTunnelClient) {
  if (error instanceof NodeError) return error;
  const { closeCode } = client.getStatus();
  const message = closeCode === RelayClientCloseCode.LimitExceeded ? 'The relay refused more connections to this machine for now'
    : `The machine could not be reached through the relay: ${failureMessage(error)}`;
  return new NodeError('node_unreachable', message, { relayCloseCode: closeCode ?? null });
}
async function authorize(client: RelayTunnelClient, headers: OutgoingHttpHeaders) {
  const response = await client.fetch('/auth/url-token', {
    method: 'POST', body: '{}', headers: { ...outgoing(headers), 'content-type': 'application/json' },
  });
  if (response.ok) return urlToken.safeParse(await response.json().catch(() => null)).data?.token;
  await response.body?.cancel();
}

export const createRelayTunnels: typeof API.createRelayTunnels = ({
  appVersion, platform, idleMs = 300000, terminalHoldMs = 60000, now = Date.now,
  allowsRelay = relayAllowedByPolicy, beforeDial = async () => undefined, createClient = createRelayTunnelClient,
}) => {
  const tunnels = new Map<string, Tunnel>();
  let closed = false;
  function retire(tunnel: Tunnel | undefined) {
    if (!tunnel || tunnels.get(tunnel.key) !== tunnel) return;
    tunnels.delete(tunnel.key);
    clearTimeout(tunnel.idle);
    tunnel.client.close();
  }
  function dial(route: RelayRoute) {
    const { relayUrl, serverId, hostEncPubJwk } = route;
    const client = createClient({
      relayUrl, serverId, hostEncPubJwk, appVersion, platform,
      createWireSocket(url) {
        if (!allowsRelay(relayUrl)) throw denied();
        return openRelayWire(url);
      },
    });
    const tunnel: Tunnel = { key: keyOf(route), client, users: 0, parkedAt: null };
    client.subscribeStatus(({ terminal, state }) => {
      if (terminal) advance(tunnel, 'terminal', now());
      else if (state === 'connected') advance(tunnel, 'connected');
    });
    tunnels.set(tunnel.key, tunnel);
    return tunnel;
  }
  async function acquire(route: RelayRoute) {
    if (!tunnels.has(keyOf(route))) await beforeDial(route).catch(() => undefined);
    if (closed) throw new NodeError('node_unreachable', 'The hub is shutting down');
    const existing = tunnels.get(keyOf(route));
    if (!allowsRelay(route.relayUrl)) { retire(existing); throw denied(); }
    const tunnel = existing ?? dial(route);
    if (advance(tunnel, 'acquire', now(), terminalHoldMs)) tunnel.client.retry();
    clearTimeout(tunnel.idle);
    let held = true;
    return {
      client: tunnel.client,
      release() {
        if (!held) return;
        held = false;
        if (!advance(tunnel, 'release') || tunnels.get(tunnel.key) !== tunnel) return;
        tunnel.idle = setTimeout(retire, idleMs, tunnel);
        tunnel.idle.unref?.();
      },
    };
  }
  const connection = (route: RelayRoute): RouteConnection => ({
    host: new URL(route.relayUrl).host,
    close: () => undefined,
    async request({ path, method = 'GET', headers = {}, body, timeoutMs, signal: parent }) {
      const signal = nodeRequestSignal(timeoutMs, parent);
      signal?.throwIfAborted();
      const { client, release } = await acquire(route);
      try {
        const response = await client.fetch(path, { method, headers: outgoing(headers, path), body: payload(body), signal: signal ?? null });
        const stream = response.body ? Readable.fromWeb(response.body) : Readable.from([]);
        stream.once('close', release);
        if (signal) addAbortSignal(signal, stream);
        return { status: response.status, headers: incoming(response.headers), body: stream };
      } catch (error) {
        release();
        throw signal?.aborted ? new NodeError('node_unreachable', 'The machine did not answer in time through the relay') : failure(error, client);
      }
    },
    async openSocket({ headers, pathWithQuery, protocols }) {
      const { client, release } = await acquire(route);
      try {
        const token = await authorize(client, headers);
        const suffix = token === undefined ? '' : `${pathWithQuery.includes('?') ? '&' : '?'}oc_url_token=${encodeURIComponent(token)}`;
        const socket = await openRelayUpstream(() => client.openWebSocket(pathWithQuery + suffix, protocols));
        socket.onClose(release);
        return socket;
      } catch (error) {
        release();
        throw failure(error, client);
      }
    },
  });
  return {
    connection,
    allows: route => allowsRelay(route.relayUrl),
    retire: route => retire(tunnels.get(keyOf(route))),
    wake(route) {
      const tunnel = tunnels.get(keyOf(route));
      if (tunnel && advance(tunnel, 'wake')) tunnel.client.retry();
    },
    close() {
      closed = true;
      for (const tunnel of tunnels.values()) retire(tunnel);
    },
  };
};

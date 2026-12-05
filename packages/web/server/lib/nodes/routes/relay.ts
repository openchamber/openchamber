import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http';
import { Readable } from 'node:stream';

import { RelayClientCloseCode, createRelayTunnelClient } from '../../relay/tunnel-client.js';
import type { RelayTunnelClient, RelayTunnelClientOptions, RelayTunnelStatus } from '../../relay/tunnel-client.js';
import { NodeError, failureMessage } from '../errors.js';
import type { RelayRoute } from '../registry.js';
import type { RouteConnection, StreamAnswer, StreamRequest } from '../transport.js';

const IDLE_RETIRE_MS = 5 * 60_000;
const TERMINAL_HOLD_MS = 60_000;
const HOP_HEADERS = new Set(['host', 'connection', 'keep-alive', 'content-length', 'transfer-encoding', 'upgrade']);

interface Tunnel {
  key: string;
  client: RelayTunnelClient;
  users: number;
  idleTimer: ReturnType<typeof setTimeout> | null;
  parkedAt: number | null;
}

export interface RelayTunnelsOptions {
  appVersion: string;
  platform: string;
  idleMs?: number;
  terminalHoldMs?: number;
  now?: () => number;
  createClient?: (options: RelayTunnelClientOptions) => RelayTunnelClient;
}

const keyOf = (route: RelayRoute) => JSON.stringify([route.relayUrl, route.serverId, route.hostEncPubJwk.x, route.hostEncPubJwk.y]);

const flatHeaders = (headers: OutgoingHttpHeaders) => {
  const flat: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    const lower = name.toLowerCase();
    if (value === undefined || HOP_HEADERS.has(lower)) continue;
    flat[lower] = Array.isArray(value) ? value.join(', ') : String(value);
  }
  return flat;
};

const incomingHeaders = (headers: Headers) => {
  const incoming: IncomingHttpHeaders = {};
  headers.forEach((value, name) => {
    if (name !== 'set-cookie') incoming[name] = value;
  });
  const cookies = headers.getSetCookie();
  if (cookies.length > 0) incoming['set-cookie'] = cookies;
  return incoming;
};

async function* bytesOf(readable: Readable) {
  for await (const chunk of readable) yield Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
}

const requestBody = (body: StreamRequest['body']) => {
  if (body === null || body === undefined) return null;
  if (Buffer.isBuffer(body)) return body;
  return bytesOf(body);
};

const describeFailure = <Failure,>(error: Failure, status: RelayTunnelStatus) => {
  if (status.closeCode === RelayClientCloseCode.LimitExceeded) return new NodeError('node_unreachable', 'The relay refused more connections to this machine for now', { relayCloseCode: status.closeCode });
  return new NodeError('node_unreachable', `The machine could not be reached through the relay: ${failureMessage(error)}`, { relayCloseCode: status.closeCode ?? null });
};

export function createRelayTunnels({ appVersion, platform, idleMs = IDLE_RETIRE_MS, terminalHoldMs = TERMINAL_HOLD_MS, now = Date.now, createClient = createRelayTunnelClient }: RelayTunnelsOptions) {
  const tunnels = new Map<string, Tunnel>();
  let closed = false;

  const retire = (tunnel: Tunnel) => {
    if (tunnels.get(tunnel.key) !== tunnel) return;
    tunnels.delete(tunnel.key);
    if (tunnel.idleTimer) clearTimeout(tunnel.idleTimer);
    tunnel.client.close();
  };

  const tunnelFor = (route: RelayRoute) => {
    const key = keyOf(route);
    const existing = tunnels.get(key);
    if (existing) return existing;
    const client = createClient({ relayUrl: route.relayUrl, serverId: route.serverId, hostEncPubJwk: route.hostEncPubJwk, appVersion, platform });
    const tunnel: Tunnel = { key, client, users: 0, idleTimer: null, parkedAt: null };
    client.subscribeStatus((status) => {
      if (status.terminal) tunnel.parkedAt ??= now();
      else if (status.state === 'connected') tunnel.parkedAt = null;
    });
    tunnels.set(key, tunnel);
    return tunnel;
  };

  const acquire = (route: RelayRoute) => {
    if (closed) throw new NodeError('node_unreachable', 'The hub is shutting down');
    const tunnel = tunnelFor(route);
    if (tunnel.parkedAt !== null && now() - tunnel.parkedAt >= terminalHoldMs) {
      tunnel.parkedAt = null;
      tunnel.client.retry();
    }
    tunnel.users += 1;
    if (tunnel.idleTimer) clearTimeout(tunnel.idleTimer);
    tunnel.idleTimer = null;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      tunnel.users -= 1;
      if (tunnel.users > 0 || tunnels.get(tunnel.key) !== tunnel) return;
      tunnel.idleTimer = setTimeout(() => retire(tunnel), idleMs);
      tunnel.idleTimer.unref?.();
    };
    return { client: tunnel.client, release };
  };

  const request = (route: RelayRoute) => async ({ method = 'GET', path, headers = {}, body = null, timeoutMs = 0 }: StreamRequest): Promise<StreamAnswer> => {
    const { client, release } = acquire(route);
    const abort = new AbortController();
    const timer = timeoutMs > 0 ? setTimeout(() => abort.abort(), timeoutMs) : null;
    try {
      const response = await client.fetch(path, { method, headers: flatHeaders(headers), body: requestBody(body), signal: abort.signal });
      const answer = response.body ? Readable.fromWeb(response.body) : Readable.from([]);
      answer.once('close', release);
      return { status: response.status, headers: incomingHeaders(response.headers), body: answer };
    } catch (error) {
      release();
      if (abort.signal.aborted) throw new NodeError('node_unreachable', 'The machine did not answer in time through the relay');
      throw describeFailure(error, client.getStatus());
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const connection = (route: RelayRoute): RouteConnection => ({
    host: new URL(route.relayUrl).host,
    request: request(route),
    close: () => undefined,
  });

  const wake = (route: RelayRoute) => {
    const tunnel = tunnels.get(keyOf(route));
    if (!tunnel || tunnel.parkedAt === null) return;
    tunnel.parkedAt = null;
    tunnel.client.retry();
  };

  const retireRoute = (route: RelayRoute) => {
    const tunnel = tunnels.get(keyOf(route));
    if (tunnel) retire(tunnel);
  };

  const close = () => {
    closed = true;
    for (const tunnel of [...tunnels.values()]) retire(tunnel);
  };

  return { connection, wake, retire: retireRoute, close };
}

export type RelayTunnels = ReturnType<typeof createRelayTunnels>;

import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

import { WebSocketServer } from 'ws';

import type { UpstreamFailure } from '../upstreams/contracts.js';
import { directoryHeaderFailure, requestedDirectories, stripCredentialQuery } from '../upstreams/forwarder.js';
import { DEV_TUNNEL_PATH, refuseUpgrade } from '../upstreams/sockets.js';
import { describeNodeFailure } from './dispatcher.js';
import type { NodeReachState } from './dispatcher.js';
import { failureCode } from './errors.js';
import { translateQuery } from './path-fields.js';
import { isUnderNodesRoot, parseNodeKey } from './paths.js';
import { NODE_ID } from './registry.js';
import { joinSockets } from './upstream-socket.js';
import type { SocketTarget, UpstreamSocket } from './upstream-socket.js';

export const TERMINAL_SOCKET_PATH = '/api/terminal/ws';
export const NODE_SOCKET_PATHS = Object.freeze([TERMINAL_SOCKET_PATH, DEV_TUNNEL_PATH]);
export const CLAIMED_SOCKET_PATH = '/api/openchamber/nodes/socket';

const protocolsOf = (req: IncomingMessage) => String(req.headers['sec-websocket-protocol'] ?? '')
  .split(',').map((protocol) => protocol.trim()).filter((protocol) => protocol.length > 0);

export interface NodeSocketsOptions {
  isBlocked: () => boolean;
  blockedMessage: string;
  isKnown: (nodeId: string) => Promise<boolean>;
  reachOf: (nodeId: string) => NodeReachState | null;
  want: (nodeId: string) => void;
  openSocket: (nodeId: string, target: Omit<SocketTarget, 'headers'>) => Promise<UpstreamSocket>;
  authorize: (req: IncomingMessage, innerPath: string) => Promise<UpstreamFailure | null>;
  logger?: { warn?: (message: string) => void };
}

export function createNodeSockets({ isBlocked, blockedMessage, isKnown, reachOf, want, openSocket, authorize, logger = console }: NodeSocketsOptions) {
  const chosenProtocols = new WeakMap<IncomingMessage, string>();
  const server = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    handleProtocols: (offered, request) => {
      const chosen = chosenProtocols.get(request);
      return chosen !== undefined && offered.has(chosen) ? chosen : false;
    },
  });
  const upstreams = new Set<UpstreamSocket>();

  const refuse = (socket: Duplex, failure: UpstreamFailure) => refuseUpgrade(socket, failure.status, failure.code, failure.message);

  const connect = async (req: IncomingMessage, socket: Duplex, head: Buffer, nodeId: string, innerPath: string, url: URL, requestedUrl: string) => {
    const denied = await authorize(Object.create(req, { url: { value: requestedUrl } }), innerPath);
    if (denied) return refuse(socket, denied);
    if (!NODE_ID.test(nodeId) || !await isKnown(nodeId)) return refuse(socket, { status: 404, code: 'node_not_found', message: 'There is no such machine.' });
    want(nodeId);
    const reach = reachOf(nodeId);
    if (reach !== null && reach !== 'online' && reach !== 'checking') return refuse(socket, { status: 503, code: 'node_unreachable', message: 'The machine cannot be reached right now.' });
    if (!translateQuery(nodeId, url.searchParams)) return refuse(socket, { status: 400, code: 'directory_outside_node', message: 'A request to a machine may name directories of that machine only.' });
    stripCredentialQuery(url);
    const upstream = await openSocket(nodeId, { pathWithQuery: `${innerPath}${url.search}`, protocols: protocolsOf(req), sendOrigin: innerPath === TERMINAL_SOCKET_PATH });
    if (socket.destroyed) {
      upstream.close(1001, 'The client left');
      return undefined;
    }
    if (upstream.protocol) chosenProtocols.set(req, upstream.protocol);
    upstreams.add(upstream);
    upstream.onClose(() => upstreams.delete(upstream));
    server.handleUpgrade(req, socket, head, (client) => joinSockets(client, upstream));
    return undefined;
  };

  const upgradeHandler = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const requestedUrl = req.url ?? '/';
    const url = new URL(requestedUrl, 'http://localhost');
    const directories = requestedDirectories(req, url);
    const named = directories.filter(isUnderNodesRoot);
    if (named.length === 0) return false;
    req.url = CLAIMED_SOCKET_PATH;
    socket.on('error', () => undefined);
    const headerFailure = directoryHeaderFailure(req);
    if (headerFailure) {
      refuse(socket, headerFailure);
      return true;
    }
    if (isBlocked()) {
      refuse(socket, { status: 403, code: 'enterprise_mode', message: blockedMessage });
      return true;
    }
    const nodeIds = new Set(named.map((directory) => parseNodeKey(directory)?.nodeId ?? ''));
    const [nodeId = ''] = nodeIds;
    if (nodeIds.size !== 1 || !nodeId || named.length !== directories.length) {
      refuse(socket, { status: 400, code: 'directory_outside_node', message: 'A request to a machine may name directories of that machine only.' });
      return true;
    }
    const innerPath = url.pathname.toLowerCase();
    if (!NODE_SOCKET_PATHS.includes(innerPath)) {
      refuse(socket, { status: 404, code: 'node_socket_unknown', message: 'No socket of a machine answers at this path.' });
      return true;
    }
    connect(req, socket, head, nodeId, innerPath, url, requestedUrl).catch((error) => {
      const failure = failureCode(error) === 'node_socket_refused'
        ? { status: 502, code: 'node_socket_refused', message: 'The machine refused the socket.' }
        : describeNodeFailure(error);
      logger.warn?.(`[nodes] socket to machine ${nodeId} failed: ${failure.code}`);
      refuse(socket, failure);
    });
    return true;
  };

  const close = () => {
    for (const upstream of upstreams) upstream.close(1001, 'The hub is closing');
    upstreams.clear();
    for (const client of server.clients ?? []) client.terminate();
    server.close();
  };

  return { upgradeHandler, close };
}

export type NodeSockets = ReturnType<typeof createNodeSockets>;

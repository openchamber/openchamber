import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer } from 'ws';
import { describeNodeFailure } from '../../node-failure.js';
import { directoryHeaderFailure, requestedDirectories, stripCredentialQuery } from '../upstreams/forwarder.js';
import { DEV_TUNNEL_PATH, refuseUpgrade } from '../upstreams/sockets.js';
import { BUN_OUTDATED, failureCode } from './errors.js';
import { translateQuery } from './path-fields.js';
import { isUnderNodesRoot, parseNodeKey } from './paths.js';
import { NODE_ID } from './registry.js';
import { showInPreview, showInTerminal } from './shown-refusals.js';
import { joinSockets } from './upstream-socket.js';
import type { UpstreamFailure } from '../upstreams/contracts.js';
import type { UpstreamSocket } from '../../../contracts/lib/nodes/upstream-socket.js';
import type * as API from '../../../contracts/lib/nodes/sockets.js';
export type { NodeSockets, NodeSocketsOptions, SocketAdmission } from '../../../contracts/lib/nodes/sockets.js';

export const TERMINAL_SOCKET_PATH = '/api/terminal/ws';
export const NODE_SOCKET_PATHS: typeof API.NODE_SOCKET_PATHS = Object.freeze([TERMINAL_SOCKET_PATH, DEV_TUNNEL_PATH]);
export const CLAIMED_SOCKET_PATH = '/api/openchamber/nodes/socket';
const failure = (status: number, code: string, message: string): UpstreamFailure => ({ status, code, message });
const outside = failure(400, 'directory_outside_node', 'A request to a machine may name directories of that machine only.');
const header = ({ headers }: IncomingMessage, name: string) => String(headers[name] ?? '');
export const isWebSocketHandshake = (req: IncomingMessage) => (req.method ?? 'GET').toUpperCase() === 'GET' &&
  header(req, 'upgrade').toLowerCase() === 'websocket' && /^[+/0-9A-Za-z]{22}==$/.test(header(req, 'sec-websocket-key').trim()) &&
  /^(?:8|13)$/.test(header(req, 'sec-websocket-version'));
export const composeSocketAdmission: typeof API.composeSocketAdmission = (admitTerminal, authorizeOther) => async (req, path) => {
  if (path !== TERMINAL_SOCKET_PATH) {
    const denied = await authorizeOther(req, path);
    return denied ? { failure: denied } : { bind: () => true, release: () => undefined };
  }
  const result = await admitTerminal(req);
  if (result.ok) return { bind: result.bind, release: result.release };
  return { failure: failure(result.status, result.status === 401 ? 'unauthorized' : 'forbidden', result.reason) };
};

export const createNodeSockets: typeof API.createNodeSockets = ({
  isBlocked, blockedMessage, isKnown, reachOf, want, isOnRelay, openSocket, authorize, logger = console,
}) => {
  const chosen = new WeakMap<IncomingMessage, string>();
  const machines = new Set<UpstreamSocket>();
  const server = new WebSocketServer({
    noServer: true, perMessageDeflate: false,
    handleProtocols(offered, req) {
      const protocol = chosen.get(req);
      return protocol !== undefined && offered.has(protocol) ? protocol : false;
    },
  });
  const refuse = (socket: Duplex, { status, code, message }: UpstreamFailure) => refuseUpgrade(socket, status, code, message);
  function report(node: string, problem: UpstreamFailure) {
    logger.warn?.(`[nodes] socket to machine ${node} failed: ${problem.code}: ${problem.message}`);
    return problem;
  }
  async function connect(req: IncomingMessage, socket: Duplex, head: Buffer, node: string, path: string, url: URL) {
    const admission = await authorize(req, path);
    if ('failure' in admission) return refuse(socket, admission.failure);
    socket.once('close', admission.release);
    if (socket.destroyed) admission.release();
    if (!NODE_ID.test(node) || !await isKnown(node)) return refuse(socket, failure(404, 'node_not_found', 'There is no such machine.'));
    await want(node);
    const reach = reachOf(node);
    if (reach && reach !== 'online' && reach !== 'checking') {
      return refuse(socket, failure(503, 'node_unreachable', 'The machine cannot be reached right now.'));
    }
    if (!translateQuery(node, url.searchParams)) return refuse(socket, outside);
    stripCredentialQuery(url);
    const terminal = path === TERMINAL_SOCKET_PATH;
    const protocols = header(req, 'sec-websocket-protocol').split(',').map(item => item.trim()).filter(Boolean);
    let machine: UpstreamSocket;
    try { machine = await openSocket(node, { pathWithQuery: path + url.search, protocols, sendOrigin: terminal }); }
    catch (error) {
      if (failureCode(error) !== BUN_OUTDATED || socket.destroyed) throw error;
      const problem = report(node, describeNodeFailure(error));
      if (protocols[0]) chosen.set(req, protocols[0]);
      server.handleUpgrade(req, socket, head, client => {
        if (!admission.bind(client)) client.terminate();
        else if (terminal) showInTerminal(client, problem, () => isOnRelay(node));
        else showInPreview(client, problem);
      });
      return;
    }
    let joined = false;
    const leave = () => { if (!joined) machine.close(1001, 'The client left'); };
    if (socket.destroyed) return leave();
    if (machine.protocol) chosen.set(req, machine.protocol);
    machines.add(machine);
    machine.onClose(() => machines.delete(machine));
    socket.once('close', leave);
    server.handleUpgrade(req, socket, head, client => {
      joined = true;
      if (admission.bind(client)) return void joinSockets(client, machine);
      client.terminate();
      machine.close(1008, 'The sign-in that opened this socket ended');
    });
  }
  return {
    upgradeHandler(req, socket, head) {
      const requested = req.url;
      const url = new URL(requested ?? '/', 'http://localhost');
      const directories = requestedDirectories(req, url);
      const named = directories.filter(isUnderNodesRoot);
      if (!named.length) return false;
      req.url = CLAIMED_SOCKET_PATH;
      socket.on('error', () => undefined);
      const nodes = new Set(named.map(directory => parseNodeKey(directory)?.nodeId ?? ''));
      const [node = ''] = nodes;
      const path = url.pathname.toLowerCase();
      const invalid = directoryHeaderFailure(req) ?? (isBlocked() ? failure(403, 'enterprise_mode', blockedMessage)
        : nodes.size !== 1 || !node || named.length < directories.length ? outside
          : !isWebSocketHandshake(req) ? failure(400, 'invalid_websocket_handshake', 'This is not a WebSocket handshake.')
            : !NODE_SOCKET_PATHS.includes(path) ? failure(404, 'node_socket_unknown', 'No socket of a machine answers at this path.') : null);
      if (invalid) refuse(socket, invalid);
      else queueMicrotask(() => {
        req.url = requested;
        connect(req, socket, head, node, path, url).catch(error => refuse(socket, report(node, failureCode(error) === 'node_socket_refused'
          ? failure(502, 'node_socket_refused', 'The machine refused the socket.') : describeNodeFailure(error))));
      });
      return true;
    },
    close() {
      for (const machine of machines) machine.close(1001, 'The hub is closing');
      machines.clear();
      for (const client of server.clients ?? []) client.terminate();
      server.close();
    },
  };
};

import type { IncomingMessage } from 'node:http';
import net from 'node:net';
import type { Duplex } from 'node:stream';
import { WebSocketServer } from 'ws';
import { trackRequestClientConnection } from '../client-auth/client-connections.js';
import { isOpaqueOriginRequest, isPasswordlessSocketOriginAllowed, needsSocketAuth } from '../security/request-security.js';
import { hasProperties } from '../shared/object-guards.js';
import { DEV_TUNNEL_PATH } from '../../dev-tunnel-path.js';
import type { WebSocket } from '../shared/websocket-contracts.js';
import type * as API from '../../../contracts/lib/dev-tunnel/runtime.js';

type Refusal = [status: number, reason: string];
const addressOf = (url: string | undefined) => URL.parse(String(url || ''), 'http://localhost');
function portOf(url: string | undefined) {
  const port = Number.parseInt(addressOf(url)?.searchParams.get('port') ?? '', 10);
  return port > 0 && port <= 65535 ? port : null;
}
export const isDevTunnelPath: typeof API.isDevTunnelPath = url => addressOf(url)?.pathname === DEV_TUNNEL_PATH;
export const createDevTunnelRuntime: typeof API.createDevTunnelRuntime = ({
  server, discoverDevServers, uiAuthController, isRequestOriginAllowed, rejectWebSocketUpgrade, logger = console,
}) => {
  const sockets = new WebSocketServer<Buffer>({ noServer: true });
  let open = 0;
  function connect(socket: WebSocket<Buffer>, port: number) {
    const hosts = ['127.0.0.1', '::1'];
    let upstream: net.Socket;
    let connected = false;
    let closed = false;
    let queued: Buffer[] = [];
    let bytes = 0;
    open++;
    function close() {
      if (closed) return;
      closed = true;
      open--;
      clearTimeout(timer);
      queued = [];
      upstream.destroy();
      try { socket.close(); } catch { void 0; }
    }
    const timer = setTimeout(() => {
      logger.warn?.(`[dev-tunnel] timed out connecting to loopback port ${port}`);
      close();
    }, 5000);
    function resume() {
      if (socket.bufferedAmount > 1000000) setTimeout(resume, 20);
      else upstream.resume();
    }
    function forward(chunk: Buffer) {
      if (socket.readyState !== socket.OPEN) return;
      socket.send(chunk);
      if (socket.bufferedAmount <= 1000000) return;
      upstream.pause();
      setTimeout(resume, 20);
    }
    function dial(index: number) {
      const candidate = net.connect({ host: hosts[index], port });
      upstream = candidate;
      candidate.setNoDelay(true);
      candidate.once('connect', () => {
        if (closed) return;
        connected = true;
        clearTimeout(timer);
        candidate.removeAllListeners('error');
        candidate.on('data', forward);
        candidate.on('error', close);
        candidate.on('close', close);
        for (const chunk of queued) candidate.write(chunk);
        queued = [];
      });
      candidate.once('error', (error: NodeJS.ErrnoException) => {
        candidate.destroy();
        if (closed) return;
        if (index + 1 < hosts.length) return dial(index + 1);
        logger.warn?.(`[dev-tunnel] could not connect to port ${port} on ${hosts.join(' or ')}: ${error.code || error.message}`);
        close();
      });
    }
    dial(0);
    socket.on('message', data => {
      if (closed) return;
      if (connected) { upstream.write(data); return; }
      queued.push(data);
      bytes += data.length;
      if (bytes <= 262144) return;
      logger.warn?.(`[dev-tunnel] dropped a connection that buffered too much before port ${port} answered`);
      close();
    });
    socket.on('close', close);
    socket.on('error', close);
  }
  async function refusal(req: IncomingMessage, port: number | null): Promise<Refusal | undefined> {
    const badOrigin: Refusal = [403, 'Invalid origin'];
    if (isOpaqueOriginRequest(req)) return badOrigin;
    if (needsSocketAuth(uiAuthController?.enabled, req)) {
      const auth = await uiAuthController?.resolveAuthContext(req, null, { allowUrlToken: true });
      if (!auth) return [401, 'UI authentication required'];
      if (req.headers?.origin?.trim()) {
        if (!await isRequestOriginAllowed(req)) return badOrigin;
      } else if (auth.type !== 'client') return [403, 'Client authentication required'];
    } else if (!await isPasswordlessSocketOriginAllowed(req, isRequestOriginAllowed)) return badOrigin;
    if (port === null) return [400, 'Invalid port'];
    if (open >= 64) return [503, 'Too many tunnel connections'];
    const found = await discoverDevServers();
    if (!found?.ok || !found.servers.some(entry => entry.port === port)) return [403, 'That port is not an available dev server'];
  }
  async function upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    if (!isDevTunnelPath(req.url)) return;
    const port = portOf(req.url);
    try {
      const refused = await refusal(req, port);
      if (refused) {
        logger.warn?.(`[dev-tunnel] refused port ${port ?? 'unknown'}: ${refused[1]}`);
        rejectWebSocketUpgrade(socket, ...refused);
      } else if (port !== null) sockets.handleUpgrade(req, socket, head, client => {
        client.once('close', trackRequestClientConnection(req, () => client.terminate()));
        connect(client, port);
      });
    } catch (error) {
      logger.warn?.(`[dev-tunnel] upgrade for port ${port ?? 'unknown'} failed: ${(hasProperties(error) && error.message) || error}`);
      rejectWebSocketUpgrade(socket, 500, 'Upgrade failed');
    }
  }
  const onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => { void upgrade(req, socket, head); };
  server.on('upgrade', onUpgrade);
  return { dispose() {
    server.off('upgrade', onUpgrade);
    sockets.close();
  } };
};

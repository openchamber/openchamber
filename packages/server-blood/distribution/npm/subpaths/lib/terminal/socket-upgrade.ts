import { binding } from '../../native.js';
import { trackRequestClientConnection } from '../client-auth/client-connections.js';
import { isOpaqueOriginRequest, isPasswordlessSocketOriginAllowed, needsSocketAuth } from '../security/request-security.js';
import { TERMINAL_WS_PATH, parseRequestPathname } from './terminal-ws-protocol.js';
import type * as Terminal from '../../../contracts/lib/terminal/socket-upgrade.js';

type Lane = 'credential' | 'local' | 'tunnel';
type Denied = Extract<Terminal.TerminalAdmission, { ok: false }>;
type Admit = ReturnType<typeof Terminal.createTerminalAdmission>;
const refusal = binding<(lane: Lane, validOrigin: boolean,
  controller: Terminal.TerminalAdmissionOptions['tunnelAuthController'], request: Parameters<Admit>[0]) => Denied | null>(
  'spaces.terminalAdmission',
);

export const createTerminalAdmission: typeof Terminal.createTerminalAdmission = ({
  uiAuthController: ui, tunnelAuthController: tunnel, isRequestOriginAllowed,
}) => async request => {
  const remote = () => !!tunnel && tunnel.classifyRequestScope(request) !== 'local';
  const invalid = { ok: false, status: 403, reason: 'Invalid origin' } as const;
  if (isOpaqueOriginRequest(request)) return invalid;
  let lane: Lane;
  let clientId: string | null;
  const required = needsSocketAuth(ui?.enabled, request);
  const credential = required && ui ? await ui.socketCredentialOf(request) : null;
  if (credential) {
    lane = 'credential';
    clientId = credential.clientId;
  } else if (remote()) {
    clientId = await (tunnel?.hubClientOf(request) ?? Promise.resolve(null));
    lane = clientId ? 'credential' : 'tunnel';
  } else {
    if (required) return { ok: false, status: 401, reason: 'UI authentication required' };
    if (!await isPasswordlessSocketOriginAllowed(request, isRequestOriginAllowed)) return invalid;
    lane = 'local';
    clientId = (await ui?.socketCredentialOf(request))?.clientId ?? null;
  }
  let revoked = false;
  let active: Terminal.ClosableSocket | undefined;
  function revoke() {
    revoked = true;
    active?.terminate();
  }
  const unbind = clientId && tunnel ? tunnel.bindHubClient(clientId, revoke) : undefined;
  const untrack = trackRequestClientConnection(request, revoke);
  function release() { unbind?.(); untrack(); }
  const denied = refusal(lane, lane === 'local' || await isRequestOriginAllowed(request), tunnel, request);
  if (denied) { release(); return denied; }
  return {
    ok: true, release,
    bind(socket) {
      if (revoked) { release(); return false; }
      if (lane === 'tunnel' && tunnel) {
        const detach = tunnel.bindTunnelSession(request, () => socket.terminate());
        if (!detach) { release(); return false; }
        socket.once('close', detach);
      }
      active = socket;
      socket.once('close', release);
      return true;
    },
  };
};

export const createTerminalSocketUpgradeHandler: typeof Terminal.createTerminalSocketUpgradeHandler = ({
  getWebSocketServer, rejectWebSocketUpgrade, logger = console, ...options
}) => {
  const admit = createTerminalAdmission(options);
  function log(error: unknown) {
    const message = error && typeof error === 'object' && 'message' in error && error.message;
    logger.warn?.(`[terminal] websocket upgrade failed: ${message || error}`);
  }
  return (req, socket, head) => {
    if (parseRequestPathname(req.url) !== TERMINAL_WS_PATH) return;
    void admit(req).then(result => {
      if (!result.ok) return rejectWebSocketUpgrade(socket, result.status, result.reason);
      socket.once('close', result.release);
      const server = getWebSocketServer();
      if (!server) return rejectWebSocketUpgrade(socket, 500, 'Terminal WebSocket unavailable');
      if (socket.destroyed) return result.release();
      try {
        server.handleUpgrade(req, socket, head, client => {
          if (result.bind(client)) server.emit('connection', client, req);
          else client.terminate();
        });
      } catch (error) {
        log(error);
        socket.destroy();
      }
    }).catch(error => {
      log(error);
      if (!socket.destroyed) rejectWebSocketUpgrade(socket, 500, 'Upgrade failed');
    });
  };
};

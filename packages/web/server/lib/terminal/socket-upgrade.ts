import { TERMINAL_WS_PATH, parseRequestPathname } from './terminal-ws-protocol.js';
import { isOpaqueOriginRequest, isPasswordlessSocketOriginAllowed, needsSocketAuth } from '../security/request-security.js';
import { trackRequestClientConnection } from '../client-auth/client-connections.js';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { RequestOriginChecker } from '../security/request-security.js';
import type { createUiAuth } from '../ui-auth/ui-auth.js';
import type { createTunnelAuth } from '../tunnels/tunnel-auth.js';
import type { WebSocketServer as TerminalWebSocketServer } from '../shared/websocket-contracts.js';

const hasErrorFields = (value: unknown): value is { message?: unknown; code?: unknown } => value != null;

type TunnelAuthController = Pick<ReturnType<typeof createTunnelAuth>, 'classifyRequestScope' | 'getActiveTunnelOrigin' | 'getTunnelSessionFromRequest' | 'bindTunnelSession' | 'hubClientOf' | 'bindHubClient'>;

export interface TerminalAdmissionOptions {
  uiAuthController?: Pick<ReturnType<typeof createUiAuth>, 'enabled' | 'socketCredentialOf'> | null | undefined;
  tunnelAuthController?: TunnelAuthController | undefined;
  isRequestOriginAllowed: RequestOriginChecker;
}

export interface TerminalSocketUpgradeOptions extends TerminalAdmissionOptions {
  getWebSocketServer: () => TerminalWebSocketServer | null;
  rejectWebSocketUpgrade(socket: Duplex, code: number, reason: string): void;
  logger?: { warn?: typeof console.warn } | undefined;
}

export interface ClosableSocket {
  terminate(): void;
  once(event: 'close', listener: () => void): void;
}

export type TerminalAdmission =
  | { ok: true; bind: (socket: ClosableSocket) => boolean; release: () => void }
  | { ok: false; status: number; reason: string };

const refused = (status: number, reason: string): TerminalAdmission => ({ ok: false, status, reason });

type Lane = 'credential' | 'local' | 'tunnel';

interface LaneChoice {
  lane: Lane;
  clientId: string | null;
  denied: TerminalAdmission | null;
}

interface ClientBinding {
  revoked: boolean;
  socket: ClosableSocket | null;
}

const bindClient = (req: IncomingMessage, tunnelAuthController: TunnelAuthController | undefined, clientId: string | null) => {
  const binding: ClientBinding = { revoked: false, socket: null };
  const revoke = () => {
    binding.revoked = true;
    binding.socket?.terminate();
  };
  const releaseHub = clientId && tunnelAuthController ? tunnelAuthController.bindHubClient(clientId, revoke) : () => undefined;
  const untrack = trackRequestClientConnection(req, revoke);
  const release = () => {
    releaseHub();
    untrack();
  };
  return { binding, release };
};

export const createTerminalAdmission = ({ uiAuthController, tunnelAuthController, isRequestOriginAllowed }: TerminalAdmissionOptions) => async (req: IncomingMessage): Promise<TerminalAdmission> => {
  const tunnelScope = () => Boolean(tunnelAuthController && tunnelAuthController.classifyRequestScope(req) !== 'local');
  if (isOpaqueOriginRequest(req)) return refused(403, 'Invalid origin');
  const tunnelLane = async (): Promise<LaneChoice> => {
    const clientId = await (tunnelAuthController?.hubClientOf(req) ?? Promise.resolve(null));
    return { lane: clientId ? 'credential' : 'tunnel', clientId, denied: null };
  };
  const chooseLane = async (): Promise<LaneChoice> => {
    if (!needsSocketAuth(uiAuthController?.enabled, req)) {
      if (tunnelScope()) return tunnelLane();
      if (!await isPasswordlessSocketOriginAllowed(req, isRequestOriginAllowed)) return { lane: 'local', clientId: null, denied: refused(403, 'Invalid origin') };
      const credential = await uiAuthController?.socketCredentialOf(req);
      return { lane: 'local', clientId: credential?.clientId ?? null, denied: null };
    }
    const credential = uiAuthController ? await uiAuthController.socketCredentialOf(req) : null;
    if (credential) return { lane: 'credential', clientId: credential.clientId, denied: null };
    if (tunnelScope()) return tunnelLane();
    return { lane: 'credential', clientId: null, denied: refused(401, 'UI authentication required') };
  };
  const { lane, clientId, denied } = await chooseLane();
  if (denied) return denied;
  const { binding, release } = bindClient(req, tunnelAuthController, clientId);
  const refuse = (status: number, reason: string) => {
    release();
    return refused(status, reason);
  };
  if (lane !== 'local' && !await isRequestOriginAllowed(req)) return refuse(403, 'Invalid origin');
  const needsTunnelSession = lane === 'tunnel';
  if (lane !== 'credential' && needsTunnelSession !== tunnelScope()) return refuse(401, 'Authentication changed');
  if (needsTunnelSession && req.headers.origin !== tunnelAuthController?.getActiveTunnelOrigin()) return refuse(403, 'Invalid origin');
  if (needsTunnelSession && !tunnelAuthController?.getTunnelSessionFromRequest(req)) return refuse(401, 'Tunnel authentication required');
  return {
    ok: true,
    release,
    bind: (socket) => {
      if (binding.revoked) {
        release();
        return false;
      }
      if (needsTunnelSession && tunnelAuthController) {
        const releaseSession = tunnelAuthController.bindTunnelSession(req, () => socket.terminate());
        if (!releaseSession) {
          release();
          return false;
        }
        socket.once('close', releaseSession);
      }
      binding.socket = socket;
      socket.once('close', release);
      return true;
    },
  };
};

export const createTerminalSocketUpgradeHandler = ({
  getWebSocketServer,
  uiAuthController,
  tunnelAuthController,
  isRequestOriginAllowed,
  rejectWebSocketUpgrade,
  logger = console,
}: TerminalSocketUpgradeOptions) => {
  const admit = createTerminalAdmission({ uiAuthController, tunnelAuthController, isRequestOriginAllowed });
  const upgradeHandler = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (parseRequestPathname(req.url) !== TERMINAL_WS_PATH) return;
    const logUpgradeFailure = ({ error }: { error: unknown }) => {
      logger.warn?.(`[terminal] websocket upgrade failed: ${(hasErrorFields(error) && error.message) || error}`);
    };
    void admit(req).then((admission) => {
      if (!admission.ok) {
        rejectWebSocketUpgrade(socket, admission.status, admission.reason);
        return;
      }
      socket.once('close', admission.release);
      const acceptingServer = getWebSocketServer();
      if (!acceptingServer) { rejectWebSocketUpgrade(socket, 500, 'Terminal WebSocket unavailable'); return; }
      if (socket.destroyed) {
        admission.release();
        return;
      }
      try {
        acceptingServer.handleUpgrade(req, socket, head, (ws) => {
          if (!admission.bind(ws)) { ws.terminate(); return; }
          acceptingServer.emit('connection', ws, req);
        });
      } catch (error) {
        logUpgradeFailure({ error });
        socket.destroy();
      }
    }).catch((error) => {
      logUpgradeFailure({ error });
      if (socket.destroyed) return;
      rejectWebSocketUpgrade(socket, 500, 'Upgrade failed');
    });
  };
  return upgradeHandler;
};

import { TERMINAL_WS_PATH, parseRequestPathname } from './terminal-ws-protocol.js';
import { isOpaqueOriginRequest, isPasswordlessSocketOriginAllowed } from '../security/request-security.js';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { RequestOriginChecker } from '../security/request-security.js';
import type { createUiAuth } from '../ui-auth/ui-auth.js';
import type { createTunnelAuth } from '../tunnels/tunnel-auth.js';
import type { WebSocketServer as TerminalWebSocketServer } from '../shared/websocket-contracts.js';

const hasErrorFields = (value: unknown): value is { message?: unknown; code?: unknown } => value != null;

type TunnelAuthController = Pick<ReturnType<typeof createTunnelAuth>, 'classifyRequestScope' | 'getActiveTunnelOrigin' | 'getTunnelSessionFromRequest' | 'bindTunnelSession' | 'hubClientOf' | 'bindHubClient'>;

export interface TerminalAdmissionOptions {
  uiAuthController?: Pick<ReturnType<typeof createUiAuth>, 'enabled' | 'ensureSessionToken'> | null | undefined;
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
  | { ok: true; bind: (socket: ClosableSocket) => boolean }
  | { ok: false; status: number; reason: string };

const refused = (status: number, reason: string): TerminalAdmission => ({ ok: false, status, reason });

type Lane = 'credential' | 'local' | 'tunnel';

interface LaneChoice {
  lane: Lane;
  hubClientId: string | null;
  denied: TerminalAdmission | null;
}

export const createTerminalAdmission = ({ uiAuthController, tunnelAuthController, isRequestOriginAllowed }: TerminalAdmissionOptions) => async (req: IncomingMessage): Promise<TerminalAdmission> => {
  const tunnelScope = () => Boolean(tunnelAuthController && tunnelAuthController.classifyRequestScope(req) !== 'local');
  if (isOpaqueOriginRequest(req)) return refused(403, 'Invalid origin');
  const originDenied = async () => (await isRequestOriginAllowed(req) ? null : refused(403, 'Invalid origin'));
  const tunnelLane = async (): Promise<LaneChoice> => {
    const hubClientId = await (tunnelAuthController?.hubClientOf(req) ?? Promise.resolve(null));
    return { lane: hubClientId ? 'credential' : 'tunnel', hubClientId, denied: await originDenied() };
  };
  const chooseLane = async (): Promise<LaneChoice> => {
    if (!uiAuthController?.enabled) {
      if (tunnelScope()) return tunnelLane();
      const allowed = await isPasswordlessSocketOriginAllowed(req, isRequestOriginAllowed);
      return { lane: 'local', hubClientId: null, denied: allowed ? null : refused(403, 'Invalid origin') };
    }
    if (await uiAuthController.ensureSessionToken(req, null)) return { lane: 'credential', hubClientId: null, denied: await originDenied() };
    if (tunnelScope()) return tunnelLane();
    return { lane: 'credential', hubClientId: null, denied: refused(401, 'UI authentication required') };
  };
  const { lane, hubClientId, denied } = await chooseLane();
  if (denied) return denied;
  const needsTunnelSession = lane === 'tunnel';
  if (lane !== 'credential' && needsTunnelSession !== tunnelScope()) return refused(401, 'Authentication changed');
  if (needsTunnelSession && req.headers.origin !== tunnelAuthController?.getActiveTunnelOrigin()) return refused(403, 'Invalid origin');
  if (needsTunnelSession && !tunnelAuthController?.getTunnelSessionFromRequest(req)) return refused(401, 'Tunnel authentication required');
  return {
    ok: true,
    bind: (socket) => {
      if (needsTunnelSession && tunnelAuthController) {
        const release = tunnelAuthController.bindTunnelSession(req, () => socket.terminate());
        if (!release) return false;
        socket.once('close', release);
      }
      if (hubClientId && tunnelAuthController) socket.once('close', tunnelAuthController.bindHubClient(hubClientId, () => socket.terminate()));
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
      const acceptingServer = getWebSocketServer();
      if (!acceptingServer) { rejectWebSocketUpgrade(socket, 500, 'Terminal WebSocket unavailable'); return; }
      if (socket.destroyed) return;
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

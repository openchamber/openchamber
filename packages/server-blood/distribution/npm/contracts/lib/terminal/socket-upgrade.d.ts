import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { RequestOriginChecker } from '../security/request-security.js';
import type { createUiAuth } from '../ui-auth/ui-auth.js';
import type { createTunnelAuth } from '../tunnels/tunnel-auth.js';
import type { WebSocketServer as TerminalWebSocketServer } from '../shared/websocket-contracts.js';
type TunnelAuthController = Pick<ReturnType<typeof createTunnelAuth>, 'classifyRequestScope' | 'getActiveTunnelOrigin' | 'getTunnelSessionFromRequest' | 'bindTunnelSession' | 'hubClientOf' | 'bindHubClient'>;
export interface TerminalAdmissionOptions {
    uiAuthController?: Pick<ReturnType<typeof createUiAuth>, 'enabled' | 'socketCredentialOf'> | null | undefined;
    tunnelAuthController?: TunnelAuthController | undefined;
    isRequestOriginAllowed: RequestOriginChecker;
}
export interface TerminalSocketUpgradeOptions extends TerminalAdmissionOptions {
    getWebSocketServer: () => TerminalWebSocketServer | null;
    rejectWebSocketUpgrade(socket: Duplex, code: number, reason: string): void;
    logger?: {
        warn?: typeof console.warn;
    } | undefined;
}
export interface ClosableSocket {
    terminate(): void;
    once(event: 'close', listener: () => void): void;
}
export type TerminalAdmission = {
    ok: true;
    bind: (socket: ClosableSocket) => boolean;
    release: () => void;
} | {
    ok: false;
    status: number;
    reason: string;
};
export declare const createTerminalAdmission: ({ uiAuthController, tunnelAuthController, isRequestOriginAllowed }: TerminalAdmissionOptions) => (req: IncomingMessage) => Promise<TerminalAdmission>;
export declare const createTerminalSocketUpgradeHandler: ({ getWebSocketServer, uiAuthController, tunnelAuthController, isRequestOriginAllowed, rejectWebSocketUpgrade, logger, }: TerminalSocketUpgradeOptions) => (req: IncomingMessage, socket: Duplex, head: Buffer) => void;
export {};

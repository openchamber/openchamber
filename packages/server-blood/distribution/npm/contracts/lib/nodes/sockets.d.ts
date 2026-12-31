import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { ClosableSocket, TerminalAdmission } from '../terminal/socket-upgrade.js';
import type { UpstreamFailure } from '../upstreams/contracts.js';
import type { NodeReachState } from './dispatcher.js';
import type { SocketTarget, UpstreamSocket } from './upstream-socket.js';
export declare const TERMINAL_SOCKET_PATH = "/api/terminal/ws";
export declare const NODE_SOCKET_PATHS: readonly string[];
export declare const CLAIMED_SOCKET_PATH = "/api/openchamber/nodes/socket";
export declare const isWebSocketHandshake: (req: IncomingMessage) => boolean;
export type SocketAdmission = {
    failure: UpstreamFailure;
} | {
    bind: (client: ClosableSocket) => boolean;
    release: () => void;
};
export declare const composeSocketAdmission: (admitTerminal: (req: IncomingMessage) => Promise<TerminalAdmission>, authorizeOther: (req: IncomingMessage, innerPath: string) => Promise<UpstreamFailure | null>) => (req: IncomingMessage, innerPath: string) => Promise<SocketAdmission>;
export interface NodeSocketsOptions {
    isBlocked: () => boolean;
    blockedMessage: string;
    isKnown: (nodeId: string) => Promise<boolean>;
    reachOf: (nodeId: string) => NodeReachState | null;
    want: (nodeId: string) => void | Promise<void>;
    isOnRelay: (nodeId: string) => boolean;
    openSocket: (nodeId: string, target: Omit<SocketTarget, 'headers'>) => Promise<UpstreamSocket>;
    authorize: (req: IncomingMessage, innerPath: string) => Promise<SocketAdmission>;
    logger?: {
        warn?: (message: string) => void;
    };
}
export declare function createNodeSockets({ isBlocked, blockedMessage, isKnown, reachOf, want, isOnRelay, openSocket, authorize, logger }: NodeSocketsOptions): {
    upgradeHandler: (req: IncomingMessage, socket: Duplex, head: Buffer) => boolean;
    close: () => void;
};
export type NodeSockets = ReturnType<typeof createNodeSockets>;

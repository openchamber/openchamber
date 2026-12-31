import type { IncomingHttpHeaders } from 'node:http';
import type { DevTunnelLogger } from '../dev-tunnel/contracts.js';
import type { SocketTarget, UpstreamSocket } from './upstream-socket.js';
export declare const PREVIEW_IDLE_MS = 60000;
type Timer = ReturnType<typeof setTimeout>;
interface PreviewPeer {
    headers: IncomingHttpHeaders;
    socket?: {
        remoteAddress?: string | null | undefined;
    } | undefined;
}
interface HubComputerChecks {
    isLocalScope: (req: PreviewPeer) => boolean;
    isHubCaller: (req: PreviewPeer) => Promise<boolean>;
}
export declare const isOnHubComputer: (req: PreviewPeer, { isLocalScope, isHubCaller }: HubComputerChecks) => Promise<boolean>;
interface PreviewListenersOptions {
    openSocket: (nodeId: string, target: Omit<SocketTarget, 'headers'>) => Promise<UpstreamSocket>;
    want: (nodeId: string) => void;
    idleMs?: number;
    setTimer?: (callback: () => void, ms: number) => Timer;
    clearTimer?: (timer: Timer) => void;
    logger?: DevTunnelLogger;
}
export declare function createPreviewListeners({ openSocket, want, idleMs, setTimer, clearTimer, logger }: PreviewListenersOptions): {
    open: (nodeId: string, port: number) => Promise<number>;
    closeAll: () => void;
};
export type PreviewListeners = ReturnType<typeof createPreviewListeners>;
export {};

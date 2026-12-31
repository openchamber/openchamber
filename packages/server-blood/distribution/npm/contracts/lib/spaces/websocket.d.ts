import type { IncomingHttpHeaders, IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { RequestOriginChecker } from '../security/request-security.js';
import type { createUiAuth } from '../ui-auth/ui-auth.js';
import type { createSpaceDispatcher } from './dispatcher.js';
interface SocketRequest extends IncomingMessage {
    originalUrl?: string;
}
interface ForwarderOptions {
    dispatcher: ReturnType<typeof createSpaceDispatcher>;
    connect: (spaceId: string) => Promise<Duplex>;
    uiAuthController: ReturnType<typeof createUiAuth> | null;
    isRequestOriginAllowed: RequestOriginChecker;
    logger?: Pick<Console, 'warn'>;
    maxSocketsPerSpace?: number;
}
interface HandshakeRequest {
    innerPath: string;
    search: string;
    requestHeaders: IncomingHttpHeaders;
    cookie: string;
}
interface SocketRefusal {
    status: unknown;
    code: unknown;
    message: unknown;
}
export declare const closeFrame: (code: number, reason: SocketRefusal['message']) => Buffer<ArrayBuffer>;
export declare const buildHandshake: ({ innerPath, search, requestHeaders, cookie }: HandshakeRequest) => string;
export declare const parseHandshakeAnswer: (buffer: Buffer) => {
    status: number;
    headers: Record<string, string>;
    rest: Buffer<ArrayBufferLike>;
} | null;
export declare function createSpaceWebSocketForwarder({ dispatcher, connect, uiAuthController, isRequestOriginAllowed, logger, maxSocketsPerSpace }: ForwarderOptions): {
    upgradeHandler: (req: SocketRequest, socket: Duplex, head: Buffer) => void;
    close: () => void;
    openSocketCount: (spaceId: string) => number;
};
export {};

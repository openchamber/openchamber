import http from 'node:http';
import { Duplex } from 'node:stream';
export declare const isRebindSafeHost: (hostHeader: string | undefined, trustedHostnames?: ReadonlySet<string>) => boolean;
export interface HostGuardOptions {
    isActive: () => boolean;
    trustedHostnames: ReadonlySet<string>;
    rejectUpgrade: (socket: Duplex, statusCode: number, reason: string) => void;
}
export declare const guardServerHosts: (server: http.Server, { isActive, trustedHostnames, rejectUpgrade }: HostGuardOptions) => http.Server<typeof http.IncomingMessage, typeof http.ServerResponse>;

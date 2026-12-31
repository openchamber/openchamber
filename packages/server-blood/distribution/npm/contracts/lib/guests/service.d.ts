import type { ChildProcess } from 'node:child_process';
import type { ServiceContribution } from '@openchamber/sdk';
import type { createGuestOpenCodeProvider } from './opencode-provider/index.js';
export declare const SERVICE_READY_TIMEOUT_MS = 15000;
type ServiceRuntime = {
    child: ChildProcess;
    port: number;
    token: string;
    status: 'starting' | 'ready' | 'failed' | 'stopped';
    packageRoot: string;
    entry: string;
    released: Promise<void>;
};
export type GuestServiceRequest = {
    guestId: string;
    guestName?: string | undefined;
    packageRoot: string;
    service: ServiceContribution | undefined;
    granted: string[] | undefined;
    persistPath: string;
    method: string;
    path: string;
    query?: Record<string, string> | undefined;
    body?: string | Uint8Array<ArrayBuffer> | undefined;
    accept?: string;
    headers?: Record<string, string> | undefined;
    timeoutMs?: number;
    idleStopMs?: number | undefined;
    signal?: AbortSignal | undefined;
};
export declare const configureGuestOpenCodeProvider: (provider: ReturnType<typeof createGuestOpenCodeProvider>) => void;
export declare const beginGuestServiceHost: ({ registryDir, readSettings, orphanSignal }?: {
    registryDir?: string | null;
    readSettings?: () => Promise<{
        locale?: unknown;
    }>;
    orphanSignal?: AbortSignal | Promise<AbortSignal>;
}) => void;
export declare const beginGuestServiceHostWithDeferredSweep: (options: Parameters<typeof beginGuestServiceHost>[0]) => (signal: AbortSignal) => void;
export declare const readGuestServiceLocale: (requested?: string) => Promise<string>;
export declare const beginGuestServiceShutdown: () => void;
export declare class GuestServiceError extends Error {
    code: 'NO_SERVICE' | 'SERVICE_FAILED' | 'REQUEST_FAILED' | 'RESPONSE_TOO_LARGE' | 'BAD_PATH' | 'BAD_METHOD' | 'DISABLED' | 'CANCELLED';
    constructor(message: string, code: GuestServiceError['code']);
}
export declare const setGuestEnabled: (guestId: string, persistPath: string, enabled: boolean) => Promise<void>;
export declare const setServiceSocketOverride: (guestId: string, socketId: string, persistPath: string, socketPath: string | null) => Promise<void>;
export declare const getServiceFailure: (guestId: string) => {
    at: number;
    output: string;
} | null;
export declare const forgetServiceFailure: (guestId: string) => void;
export declare const getServiceStatus: (guestId: string) => ServiceRuntime['status'];
export declare const holdGuestService: (guestId: string) => () => void;
export declare const stopGuestService: (guestId: string) => Promise<void>;
export declare const guestIdOfServiceToken: (token: string) => string | null;
export declare const onGuestServiceEnded: (listener: (guestId: string) => void) => () => void;
export declare const readServicePid: (guestId: string) => number | null;
export declare const stopAllGuestServices: () => Promise<void>;
export declare const openGuestServiceRequest: ({ guestId, guestName, packageRoot, service, granted, persistPath, method, path: requestPath, query, body, accept, headers: extraHeaders, timeoutMs, idleStopMs, signal, }: GuestServiceRequest) => Promise<{
    response: Response;
    finished: () => void;
}>;
export declare const proxyGuestServiceBytes: ({ responseMax, ...params }: GuestServiceRequest & {
    responseMax: number;
}) => Promise<{
    status: number;
    bytes: Buffer<ArrayBufferLike>;
}>;
export declare const proxyGuestServiceRequest: ({ responseMax, ...params }: GuestServiceRequest & {
    responseMax?: number;
}) => Promise<{
    status: number;
    body: string;
}>;
export {};

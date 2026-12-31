import type { IncomingMessage, OutgoingHttpHeader, Server } from 'node:http';
import type { Application } from './shared/http-contracts.js';
export interface DesktopRuntimeConfig {
    apiBaseUrl?: unknown;
    requestHeaders?: unknown;
    serverId?: unknown;
}
type RuntimeConfigReader = () => DesktopRuntimeConfig | null;
type SessionResponse = {
    setHeader: (name: string, value: OutgoingHttpHeader) => void;
};
export interface RealtimeProxyOptions {
    app: Application | null;
    server: Server | null;
    getDesktopRuntimeConfig: RuntimeConfigReader | null;
    getUiAuthController?: () => {
        ensureSessionToken?: (req: IncomingMessage, res: SessionResponse) => string | null | Promise<string | null>;
    } | null;
    isRequestOriginAllowed?: (req: IncomingMessage) => boolean | Promise<boolean>;
}
export declare const buildRealtimeProxySseUrl: (localOrigin: string, targetUrl: string) => string;
export declare const buildRealtimeProxyWsUrl: (localOrigin: string, targetUrl: string) => string;
export declare const attachRealtimeProxy: ({ app, server, getDesktopRuntimeConfig, getUiAuthController, isRequestOriginAllowed }: RealtimeProxyOptions) => {
    stop: () => void;
};
export {};

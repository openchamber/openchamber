import type { HostEndpoints } from './machine.js';
import type { SignedRelayRoute } from './api-client.js';
export declare const ACCOUNT_LOGIN_CALLBACK_PATH = "/auth/account/callback";
export declare const createHostEndpoints: ({ lanUrls, tunnelUrl, publicOrigin, localPort, relay, signLan }: {
    lanUrls: () => string[];
    tunnelUrl: () => string | null;
    publicOrigin: () => Promise<string | null>;
    localPort: () => number;
    relay: () => Promise<{
        connected: boolean;
        route: SignedRelayRoute | null;
    }>;
    signLan: (url: string) => Promise<string | null>;
}) => () => Promise<HostEndpoints>;

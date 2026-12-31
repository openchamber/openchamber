import type { RemoteClient } from '../client-auth/contracts.js';
import type { SessionAccount } from './account-session.js';
import type { UrlAuthScope } from './url-auth-paths.js';
export declare const URL_AUTH_TOKEN_TTL_MS: number;
export declare const URL_AUTH_TOKEN_PREFIX = "oc_url_";
export type { UrlAuthScope };
export interface UrlAuthIssuedTo {
    client?: RemoteClient;
    hubServerId?: string | null;
    account?: SessionAccount | null;
}
export interface UrlAuthentication extends UrlAuthIssuedTo {
    ok: true;
    sessionToken: string;
}
interface UrlAuthEntry {
    sessionToken: string;
    expiresAt: number;
    scope: UrlAuthScope | null;
    issuedTo: UrlAuthIssuedTo | null;
}
export declare function createUrlAuthTokens(now?: () => number): {
    issue: (sessionToken: string, scope?: UrlAuthScope | null, issuedTo?: UrlAuthIssuedTo | null) => {
        token: string;
        expiresAt: number;
        expiresIn: number;
    };
    find: (token: string | null) => UrlAuthEntry | null;
    authenticationOf: (entry: UrlAuthEntry) => UrlAuthentication;
    revokeClient: (clientId: string) => void;
    clear: () => void;
};

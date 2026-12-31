import type { GuestAuthEntry } from './auth-store.js';
import type { IntegrationContribution } from '@openchamber/sdk';
import type { GuestRecord, JsonValue } from './contracts.js';
type GuestAuthOptions = {
    guest: GuestRecord;
    persistPath: string;
};
type Integration = IntegrationContribution | undefined;
export declare class GuestOAuthError extends Error {
    code: string;
    constructor(message: string, code?: string);
}
export declare const createPkcePair: () => {
    verifier: string;
    challenge: string;
};
declare const postForm: (url: string, body: Record<string, string | undefined>) => Promise<{
    accessToken: string;
    refreshToken: string | null;
    tokenType: string;
    expiresAt: number;
}>;
declare const exchangeAuthorizationCode: (tokenUrl: string, formBody: Record<string, string | undefined>, jsonBody: Record<string, JsonValue | undefined>) => Promise<{
    accessToken: string;
    refreshToken: string | null;
    tokenType: string;
    expiresAt: number;
}>;
export declare const guestAuthorizationHeader: (token: string, authorization: string) => string;
export declare const encodeBasicCredential: (username: string, token: string) => string;
export declare const guestRedirectUri: (origin: string, guestId: string) => string;
export declare const toPublicGuestAuth: (entry: GuestAuthEntry | null | undefined, integration: Integration, sections?: GuestRecord['settings']) => {
    connected: boolean;
    account: string;
    hasClient: boolean;
    settings: {
        [x: string]: string;
    };
    secretsSet: string[];
};
export declare const toolLinkSettingsOf: (entry: GuestAuthEntry | null | undefined, guest: GuestRecord) => {
    [k: string]: any;
};
export declare const credentialTarget: (integration: Integration) => {
    apiOrigin: string;
    authorizeUrl?: string | undefined;
    tokenUrl?: string | undefined;
} | null;
export declare const storedTokensUsable: (stored: GuestAuthEntry | null, integration: Integration) => boolean;
export declare const takeUsableGuestAuth: (guest: GuestRecord, persistPath: string) => Promise<{
    clientId?: string | undefined;
    clientSecret?: string | undefined;
    accessToken?: string | undefined;
    refreshToken?: string | null | undefined;
    tokenType?: string | undefined;
    expiresAt?: number | null | undefined;
    account?: string | undefined;
    settings?: Record<string, string> | undefined;
    extensionSettings?: Record<string, {
        value: string;
        secret: boolean;
    }> | undefined;
    authorizedAt?: number | undefined;
    target?: {
        apiOrigin: string;
        authorizeUrl?: string | undefined;
        tokenUrl?: string | undefined;
    } | undefined;
    clientTarget?: {
        apiOrigin: string;
        authorizeUrl?: string | undefined;
        tokenUrl?: string | undefined;
    } | undefined;
}>;
export declare const saveGuestOAuthClient: ({ guest, persistPath, clientId, clientSecret }: GuestAuthOptions & {
    clientId: string;
    clientSecret?: string | undefined;
}) => Promise<{
    clientId?: string | undefined;
    clientSecret?: string | undefined;
    accessToken?: string | undefined;
    refreshToken?: string | null | undefined;
    tokenType?: string | undefined;
    expiresAt?: number | null | undefined;
    account?: string | undefined;
    settings?: Record<string, string> | undefined;
    extensionSettings?: Record<string, {
        value: string;
        secret: boolean;
    }> | undefined;
    authorizedAt?: number | undefined;
    target?: {
        apiOrigin: string;
        authorizeUrl?: string | undefined;
        tokenUrl?: string | undefined;
    } | undefined;
    clientTarget?: {
        apiOrigin: string;
        authorizeUrl?: string | undefined;
        tokenUrl?: string | undefined;
    } | undefined;
}>;
export declare const saveGuestAccessToken: ({ guest, persistPath, token, username }: GuestAuthOptions & {
    token: string;
    username?: string | undefined;
}) => Promise<{
    connected: boolean;
    account: string;
}>;
export declare const startGuestAuthorization: ({ guest, persistPath, origin }: GuestAuthOptions & {
    origin: string;
}) => Promise<{
    authorizationUrl: string;
    expiresIn: number;
}>;
export declare const consumeGuestAuthorization: ({ guest, persistPath, code, state, error, errorDescription }: GuestAuthOptions & {
    code?: string;
    state?: string;
    error?: string;
    errorDescription?: string;
}) => Promise<{
    connected: boolean;
    account: string;
}>;
export declare const refreshGuestAccessToken: ({ guest, persistPath }: GuestAuthOptions) => Promise<string | null>;
export declare const clearGuestPendingForTests: () => void;
export { exchangeAuthorizationCode, postForm as postTokenForm };

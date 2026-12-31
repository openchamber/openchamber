export type TrackerOAuthTarget = {
    authorizeUrl: string;
    tokenUrl: string;
};
export type TrackerOAuthClient = {
    id: string;
    secret?: string;
};
type AuthorizationStart = {
    providerId: string;
    instance: string;
    client: TrackerOAuthClient;
    target: TrackerOAuthTarget;
    scopes: string[];
    redirectUri: string;
    connection: symbol;
    attempt: string;
    accountId: string | null;
};
type PendingAuthorization = Omit<AuthorizationStart, 'scopes'> & {
    verifier: string;
    expiresAt: number;
};
export declare const trackerRedirectUri: (origin: string, providerId: string) => string;
export declare const resolveOAuthEndpoint: (value: string, instance: string) => string;
export declare const oauthTargetOf: ({ authorizeUrl, tokenUrl }: TrackerOAuthTarget, instance: string) => {
    authorizeUrl: string;
    tokenUrl: string;
};
export declare const createTrackerOAuth: ({ now }?: {
    now?: () => number;
}) => Readonly<{
    start: ({ providerId, instance, client, target, scopes, redirectUri, connection, attempt, accountId }: AuthorizationStart) => {
        authorizationUrl: string;
        expiresIn: number;
        attempt: string;
    };
    take: ({ providerId, state }: {
        providerId: string;
        state: string;
    }) => PendingAuthorization | null;
    dropProvider: (providerId: string) => void;
    cancel: ({ providerId, attempt }: {
        providerId: string;
        attempt: string;
    }) => symbol | null;
    exchange: (pending: Pick<PendingAuthorization, 'target' | 'redirectUri' | 'client' | 'verifier'>, code: string) => Promise<{
        accessToken: string;
        refreshToken: string | null;
        tokenType: string;
        expiresAt: number;
    }>;
    refresh: ({ tokenUrl, refreshToken, client }: {
        tokenUrl: string;
        refreshToken: string;
        client: TrackerOAuthClient;
    }) => Promise<{
        accessToken: string;
        refreshToken: string | null;
        tokenType: string;
        expiresAt: number;
    }>;
}>;
export {};

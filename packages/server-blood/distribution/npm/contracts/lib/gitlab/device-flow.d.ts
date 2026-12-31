export interface GitLabOAuthPayload {
    version?: unknown;
    error?: unknown;
    error_description?: unknown;
    device_code?: unknown;
    user_code?: unknown;
    verification_uri?: unknown;
    verification_uri_complete?: unknown;
    expires_in?: unknown;
    interval?: unknown;
    access_token?: unknown;
    refresh_token?: unknown;
    scope?: unknown;
}
export interface GitLabDeviceAuthorization extends GitLabOAuthPayload {
    device_code: string;
    user_code: string;
    verification_uri: string;
    expires_in: number;
    interval: number;
}
export interface GitLabOAuthOptions {
    origin: string;
    clientId: string;
    fetch?: typeof fetch;
    timeoutMs?: number;
}
export interface GitLabAuthCapability {
    available: boolean;
    reason?: string;
}
export interface GitLabOAuthRenewal {
    refreshToken?: string;
    expiresIn?: number;
}
type GitLabDeviceExchange = {
    status: 'authorization_pending';
} | {
    status: 'slow_down';
} | {
    status: 'error';
    error: unknown;
    message: unknown;
} | ({
    status: 'connected';
    accessToken: string;
    scope: string;
} & GitLabOAuthRenewal);
export declare const defaultGitLabClientId: (origin: string) => "" | "b5db9852a2368e2fd232a9945d94123fb61cf4af67e7eca680418929f93bcf59";
export declare function resolveGitLabClientId(origin: string, readSettings?: (() => Promise<{
    gitlabClientId?: unknown;
} | null>) | undefined): Promise<string>;
export declare function confirmGitLabInstance({ origin, fetch: fetchImpl, timeoutMs }: Omit<GitLabOAuthOptions, 'clientId'>): Promise<boolean>;
export declare function probeGitLabAuth({ origin, clientId, fetch: fetchImpl, timeoutMs, glabAvailable, noDeviceGrant }: GitLabOAuthOptions & {
    glabAvailable?: boolean;
    noDeviceGrant?: boolean;
}): Promise<{
    confirmed: boolean;
    device: {
        available: boolean;
        reason: string;
    };
    pat: {
        available: boolean;
        reason: string;
    };
    cli: {
        available: boolean;
        reason: string;
    };
} | {
    confirmed: boolean;
    device: {
        available: boolean;
        reason: string;
    };
    pat: {
        reason?: undefined;
        available: boolean;
    };
    cli: GitLabAuthCapability;
} | {
    confirmed: boolean;
    device: {
        reason?: undefined;
        available: boolean;
    };
    pat: {
        reason?: undefined;
        available: boolean;
    };
    cli: GitLabAuthCapability;
}>;
export declare function startGitLabDeviceFlow({ origin, clientId, fetch: fetchImpl, timeoutMs }: GitLabOAuthOptions): Promise<GitLabDeviceAuthorization>;
export declare function exchangeGitLabDeviceCode({ origin, clientId, deviceCode, fetch: fetchImpl, timeoutMs }: GitLabOAuthOptions & {
    deviceCode: string;
}): Promise<GitLabDeviceExchange>;
export declare function refreshGitLabAccessToken({ origin, clientId, refreshToken, fetch: fetchImpl, timeoutMs }: GitLabOAuthOptions & {
    refreshToken: string;
}): Promise<{
    refreshToken?: string;
    expiresIn?: number;
    accessToken: string;
}>;
export {};

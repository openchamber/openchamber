export interface LinearUser {
    id: string;
    name: string | null;
    displayName: string | null;
    email: string | null;
    avatarUrl: string | null;
}
export interface LinearOrganization {
    id: string;
    name: string;
    urlKey: string | null;
}
export interface LinearAuth {
    accessToken: string;
    refreshToken: string | null;
    tokenType: string;
    expiresAt: number | null;
    scope: string;
    createdAt: number | null;
    authorizedAt: number | null;
    user: LinearUser | null;
    organization: LinearOrganization | null;
    current: boolean;
    workspaceId: string;
}
interface LinearAuthInput {
    accessToken?: unknown;
    refreshToken?: unknown;
    tokenType?: unknown;
    expiresAt?: unknown;
    scope?: unknown;
    createdAt?: unknown;
    authorizedAt?: unknown;
    user?: unknown;
    organization?: unknown;
    current?: unknown;
    workspaceId?: unknown;
}
export declare function getLinearAuth(): LinearAuth | null;
export declare function getLinearAuthByWorkspaceId(workspaceId?: string | null): LinearAuth | null;
export declare function getLinearAuthWorkspaces(): {
    id: string;
    name: string | null;
    urlKey: string | null;
    current: boolean;
    user: LinearUser | null;
    authorizedAt: number | null;
}[];
export declare function listLinearOAuthAccounts(file?: string): {
    provider: string;
    instance: null;
    account: string;
    label: string;
}[];
export declare function setLinearAuth(input: LinearAuthInput, options?: {
    activate?: boolean;
}): LinearAuth;
export declare function activateLinearAuth(workspaceId: string): boolean;
export declare function clearLinearAuth(workspaceId?: string | null): boolean;
export declare function isLinearAccessTokenStale(expiresAt: number | null | undefined, now?: number): boolean;
export declare function toLinearPublicStatus(auth: LinearAuth | null | undefined, workspaces?: {
    id: string;
    name: string | null;
    urlKey: string | null;
    current: boolean;
    user: LinearUser | null;
    authorizedAt: number | null;
}[]): {
    connected: boolean;
    user?: undefined;
    organization?: undefined;
    scope?: undefined;
    workspaces?: undefined;
} | {
    connected: boolean;
    user: LinearUser | null;
    organization: LinearOrganization | null;
    scope: string | undefined;
    workspaces: {
        id: string;
        name: string | null;
        urlKey: string | null;
        current: boolean;
        user: LinearUser | null;
        authorizedAt: number | null;
    }[];
};
export declare function getLinearClientId(): string;
export declare function getLinearClientSecret(): string;
export declare function getLinearScopes(): string;
export declare function getLinearBrokerUrl(): string;
export declare function getLinearRedirectUri(): string;
export declare function getLinearSessionCommentsEnabled(): boolean;
export declare function setLinearSessionCommentsEnabled(enabled: boolean): Promise<boolean>;
export declare function getLinearAuthFilePath(): string;
export declare const DEFAULT_LINEAR_CLIENT_ID_VALUE = "91bbe26a69a2c8568d3683f1e01e776c";
export {};

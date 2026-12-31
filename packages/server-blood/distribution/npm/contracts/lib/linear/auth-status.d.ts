import type { linearLibraries } from './index.js';
type LinearLibraries = typeof linearLibraries;
type LinearAuthorization = Awaited<ReturnType<LinearLibraries['consumeAuthorizationCallback']>>;
export declare function storeLinearAuthorization(libraries: LinearLibraries, result: LinearAuthorization): Promise<import("./auth.js").LinearAuth>;
export declare function readLinearAuthStatus(libraries: LinearLibraries): Promise<{
    connected: boolean;
    user?: undefined;
    organization?: undefined;
    scope?: undefined;
    workspaces?: undefined;
} | {
    connected: boolean;
    user: import("./auth.js").LinearUser | null;
    organization: import("./auth.js").LinearOrganization | null;
    scope: string | undefined;
    workspaces: {
        id: string;
        name: string | null;
        urlKey: string | null;
        current: boolean;
        user: import("./auth.js").LinearUser | null;
        authorizedAt: number | null;
    }[];
}>;
export declare function disconnectCurrentLinearWorkspace(libraries: LinearLibraries): Promise<boolean>;
export {};

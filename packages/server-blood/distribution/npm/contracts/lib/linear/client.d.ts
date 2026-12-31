import type { LinearOrganization, LinearUser } from './auth.js';
interface LinearIdentity {
    user: LinearUser;
    organization: LinearOrganization | null;
}
export interface LinearGraphqlVariables {
    first?: number;
    after?: unknown;
    filter?: unknown;
    id?: string;
    input?: {
        stateId?: string;
        issueId?: string;
        body?: string;
    };
    term?: string;
}
export declare function fetchLinearGraphql(accessToken: string | null | undefined, query: string, variables?: LinearGraphqlVariables): Promise<Record<string, unknown>>;
export declare function fetchLinearIdentity(accessToken: string): Promise<LinearIdentity>;
export declare function getValidLinearAccessToken(workspaceId?: string | null): Promise<string | null>;
export {};

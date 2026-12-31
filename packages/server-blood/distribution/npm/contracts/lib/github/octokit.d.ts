import { Octokit } from '@octokit/rest';
import type { AuthJson } from '../source-control/auth-storage.js';
export interface SourceControlIdentity {
    provider: string;
    instance: string;
    accountId: string | null | undefined;
}
interface AccountOptions {
    onUnauthorized?: (identity: SourceControlIdentity, persisted: boolean) => void | Promise<void>;
}
type IdentifiedOctokit = Octokit & {
    openChamberCacheIdentity?: string;
    openChamberHost?: string;
};
export declare function createOctokit(token: AuthJson, accountId?: string, host?: string): IdentifiedOctokit;
export declare function getOctokitCacheIdentity(octokit: IdentifiedOctokit | null | undefined): any;
export declare function selectTokenForHost(host: string | null | undefined, { ghToken, storedToken, ghCliActive }: {
    ghToken: string | null;
    storedToken: string | null | undefined;
    ghCliActive: boolean;
}): string | null | undefined;
export declare function getOctokitOrNull(host?: string | null): Promise<any>;
export declare function getGitHubCliCredential(accountId: string | null | undefined, revision?: number): Promise<{
    credentialId: string;
    accountId: string | null | undefined;
    credentialRevision: number;
    providerUserId: string;
    accessToken: string;
    source: 'cli';
    status: 'valid';
    user: any;
} | null>;
export declare function getOctokitForHost(host: string | null | undefined, options?: AccountOptions): Promise<any>;
export declare function getOctokitForAccountId(accountId: string | undefined, options?: AccountOptions): Promise<{
    accountId: string | undefined;
    credentialRevision: number;
    providerUserId: string;
    source: string;
    user: any;
    octokit: any;
} | null>;
export {};

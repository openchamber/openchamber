import type { AuthCredential } from '../source-control/auth-storage.js';
import type { GitLabUser } from './user.js';
export declare const accountView: (origin: string, account: AuthCredential, current: boolean, accounts: readonly AuthCredential[]) => {
    id: string;
    credentialId: string;
    credentialRevision: number;
    providerUserId: string;
    providerUserStatus: string;
    user: {
        id: number | string;
        login: string;
        avatarUrl?: string;
        name?: string;
        email?: string;
        provider: string;
        instance: string;
    };
    scope: string;
    current: boolean;
    source: "oauth" | "pat";
    status: string;
};
export declare const cliAccountView: (origin: string, user: GitLabUser, current: boolean) => {
    id: string;
    credentialId: string;
    credentialRevision: number;
    providerUserId: string;
    providerUserStatus: string;
    user: {
        id: number;
        login: string;
        avatarUrl?: string;
        name?: string;
        email?: string;
        provider: string;
        instance: string;
    };
    current: boolean;
    source: string;
    status: string;
};

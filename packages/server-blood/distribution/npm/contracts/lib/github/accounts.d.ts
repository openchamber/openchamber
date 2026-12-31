import { mapAccount, mapUser } from './mappers.js';
import type { AuthJson, AuthUserInput } from '../source-control/auth-storage.js';
import type { GitHubProviderOptions } from './provider.js';
import type { createOctokit as createGitHubOctokit } from './octokit.js';
type AuthUser = AuthUserInput;
type Instance = {
    instance: string;
};
type TargetAccount = Instance & {
    accountId: string;
};
interface AccountsOptions {
    createOctokit: () => Promise<typeof createGitHubOctokit>;
    events: GitHubProviderOptions['events'];
    fetch?: typeof fetch | undefined;
    timeoutMs?: number | undefined;
}
interface CliStatus {
    available: boolean;
    disabled: boolean;
    active: boolean;
    user?: AuthUser | null;
}
export interface DeviceGrantResult {
    userCode: string;
    verificationUri: string;
    expiresIn: number;
    interval: number;
    scope: string;
    verificationUriComplete?: string;
}
export interface GitHubAccountStatus {
    provider: string;
    instance: string;
    status: 'connected' | 'disconnected' | 'temporarily-unavailable';
    connected: boolean;
    accounts: ReturnType<typeof mapAccount>[];
    message?: string;
    user?: ReturnType<typeof mapUser>;
    scope?: string;
    cli?: Omit<CliStatus, 'user'> & {
        user?: ReturnType<typeof mapUser>;
    };
}
export declare function createGitHubAccounts({ createOctokit, events, fetch: fetchImpl, timeoutMs }: AccountsOptions): Readonly<{
    capabilities: ({ instance }: Instance) => Promise<{
        authentication: boolean;
        authenticationMethods: {
            device: {
                available: boolean;
                reason: string;
            } | {
                reason?: undefined;
                available: boolean;
            };
            pat: {
                available: boolean;
                reason?: undefined;
            } | {
                available: boolean;
                reason: string;
            };
            cli: {
                available: boolean;
            };
        };
    }>;
    status: (args_0: Instance) => Promise<GitHubAccountStatus>;
    accounts: (args_0: Instance) => Promise<{
        id: string;
        credentialId: string;
        credentialRevision: number | undefined;
        providerUserId: string | undefined;
        providerUserStatus: string;
        user: import("./mappers.js").User;
        scope: string | undefined;
        current: boolean;
        source: string;
        status: string;
        usable: boolean;
    }[]>;
    startDeviceFlow: ({ instance }: Instance) => Promise<{
        flow: {
            deviceCode: string;
            clientId: string;
            expiresIn: number;
        };
        result: DeviceGrantResult;
    }>;
    completeDeviceFlow: (args_0: Instance & {
        deviceCode: string;
        clientId: string;
    }, args_1: {
        consume(): void;
    }) => Promise<{
        pending: boolean;
        body: {
            connected: boolean;
            status: string | number | true | AuthJson[] | {
                [key: string]: AuthJson;
            };
            error: string | number | true | AuthJson[] | {
                [key: string]: AuthJson;
            };
            user?: undefined;
            scope?: undefined;
        };
    } | {
        pending: boolean;
        body: {
            status?: undefined;
            error?: undefined;
            connected: boolean;
            user: import("./mappers.js").User;
            scope: string;
        };
    }>;
    connectToken: (args_0: Instance & {
        token: string;
    }) => Promise<{
        connected: boolean;
        user: import("./mappers.js").User;
    }>;
    activate: (args_0: TargetAccount) => Promise<GitHubAccountStatus>;
    setCliDisabled: (args_0: Instance & {
        disabled: boolean;
    }) => Promise<{
        available: boolean;
        disabled: boolean;
    }>;
    remove: (args_0: TargetAccount) => Promise<{
        removed: boolean;
    }>;
}>;
export {};

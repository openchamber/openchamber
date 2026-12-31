export declare function isTrustedGitHubHost(host?: string | null): boolean;
export declare function isTrustedGitHubHostOrStored(host?: string | null): Promise<boolean>;
export declare function hasStoredGhLogin(host?: string | null): boolean;
export declare function storedGhLogins(host?: string | null): {
    active: null;
    logins: never[];
} | {
    active: string;
    logins: string[];
};
export declare function storedGhLoginUser(host?: string | null): {
    id: number;
    login: string;
} | null;
export declare function listTrustedGitHubHosts(): string[];

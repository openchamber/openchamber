export declare const isGitHubEnterpriseCloudHost: (host: string | null | undefined) => boolean;
export declare function gitHubApiBaseUrl(host: string | null | undefined): string;
export declare function gitHubInstanceOfApiHost(hostname: string | null | undefined): string;
export declare const isGitHubSshUser: (user: string | null | undefined, host: string | null | undefined) => boolean;
export declare function repositoryOfApiUrl<Repository extends {
    owner: string;
    repo: string;
}>(repositories: readonly Repository[], url: string, instance: string): Repository | null;

interface SshHost {
    hostname: string | null;
}
type HostReader = (host: string, user: string) => Promise<SshHost | null> | SshHost | null;
interface HostResolverOptions {
    configFile?: string;
    read?: HostReader;
}
export declare const isSshHostName: (value: string | null | undefined) => boolean;
export declare const sshUserOf: (value: string) => string | null;
export declare function createSshHostResolver({ configFile, read }?: HostResolverOptions): (host: string | null | undefined, user?: string | null) => Promise<SshHost | null>;
export declare function sshHostNameOf(host: string | null | undefined, user?: string | null, resolve?: (host: string | null | undefined, user?: string | null) => Promise<SshHost | null>): Promise<string | null>;
export declare function sshHostReaches(host: string | null | undefined, hostname: string | null | undefined, user?: string | null, resolve?: (host: string | null | undefined, user?: string | null) => Promise<SshHost | null>): Promise<boolean>;
type HostReach = (host: string, hostname: string, user: string | null) => Promise<boolean>;
export declare function sshRemoteUrlsReaching(urls: ReadonlyArray<string | null | undefined>, hostname: string, reaches?: HostReach): Promise<Set<string>>;
export declare function scpRemoteReaches(remoteUrl: string, hostname: string | null, reaches?: HostReach): Promise<boolean>;
type HostNameOf = (host: string, user: string | null) => Promise<string | null>;
type DisplayedRemote = {
    fetch: {
        displayUrl: string;
    };
    push: {
        displayUrl: string;
    };
};
export declare function withSshHostNames<Repository extends {
    remotes: DisplayedRemote[];
}>(repository: Repository, nameOf?: HostNameOf): Promise<Repository>;
export {};

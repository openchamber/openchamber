interface RepositoryPath {
    owner: string;
    name: string;
}
export interface GiteaRepository extends RepositoryPath {
    repoPath: string;
    url: string;
}
export interface ResolvedGiteaRepository extends GiteaRepository {
    remoteName: string;
}
export interface GiteaRemote {
    name: string;
    fetchUrl: string;
    pushUrl?: string;
}
export interface GiteaRemoteOptions {
    sshHosts?: ReadonlySet<string> | null;
    sshUrl?: string | null;
}
export interface GiteaRepoDependencies {
    getRemotes?: (directory: string) => Promise<GiteaRemote[]>;
    getStatus?: (directory: string, options: {
        mode: 'light';
    }) => Promise<{
        tracking?: string | null;
    } | null>;
    sshHostReaches?: (host: string, hostname: string, user: string | null) => Promise<boolean>;
    sshUrl?: string | null;
}
export declare function parseGiteaRemoteUrl(raw: string | null | undefined, instance: string, { sshHosts, sshUrl }?: GiteaRemoteOptions): GiteaRepository | null;
export declare function resolveGiteaReposFromDirectory(directory: string, instance: string, explicitRemote?: string | null, dependencies?: GiteaRepoDependencies): Promise<{
    repos: {
        owner: string;
        name: string;
        repoPath: string;
        url: string;
        remoteName: string;
    }[];
}>;
export {};

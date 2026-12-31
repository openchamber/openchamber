export declare const normalizeRepositoryUrl: (remoteUrl: string) => string | null;
export interface RepositoryRemote {
    name: string;
    fetchUrl: string;
}
export declare const repositoryIdentityOfRemotes: (remotes: readonly RepositoryRemote[]) => string | null;

export interface GerritRemote {
    name: string;
    fetchUrl: string;
    pushUrl?: string;
}
export interface GerritRepositoryDependencies {
    getRemotes?: (directory: string) => Promise<GerritRemote[]>;
    getStatus?: (directory: string, options: {
        mode: 'light';
    }) => Promise<{
        tracking?: string | null;
    }>;
}
export declare function parseGerritRemoteUrl(raw: string, instance: string): {
    owner: string;
    name: string;
    project: string;
    repoPath: string;
    url: string;
} | null;
export declare function resolveGerritProjectsFromDirectory(directory: string, instance: string, explicitRemote?: string, dependencies?: GerritRepositoryDependencies): Promise<{
    repos: {
        owner: string;
        name: string;
        project: string;
        repoPath: string;
        url: string;
        remoteName: string;
    }[];
}>;

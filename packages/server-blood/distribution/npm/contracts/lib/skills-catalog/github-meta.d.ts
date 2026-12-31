export declare function fetchGitHubRepoMetas(normalizedRepos: Array<string | null | undefined>): Promise<{
    [k: string]: object | null;
}>;
export declare function clearGitHubMetaCache(): void;

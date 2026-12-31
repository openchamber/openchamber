export interface GitLabRemote {
    name: string;
    fetchUrl: string;
    pushUrl: string;
}
export interface GitLabProjectRemote {
    projectPath: string;
    url: string;
    remoteName: string | undefined;
}
export interface GitLabDirectoryProjects {
    branch: string;
    tracking: string;
    projects: GitLabProjectRemote[];
}
export interface GitLabProjectDependencies {
    getRemotes?: (directory: string) => Promise<GitLabRemote[]>;
    getStatus?: (directory: string, options: {
        mode: 'light';
    }) => Promise<{
        current?: string | null;
        tracking?: string | null;
    } | null>;
    exactRemote?: boolean;
    sshHostReaches?: (host: string, hostname: string, user: string | null) => Promise<boolean>;
    sshUrl?: string | null;
}
export interface GitLabRemoteOptions {
    sshHosts?: ReadonlySet<string> | null;
    sshUrl?: string | null;
}
export declare function parseGitLabRemoteUrl(raw: string | null | undefined, instance: string, { sshHosts, sshUrl }?: GitLabRemoteOptions): {
    projectPath: string;
    url: string;
} | null;
export declare function parseGitLabSshProjectPath(raw: string): string | null;
export declare function rankGitLabRemotes(remotes: ReadonlyArray<{
    name: string;
}>, explicitRemote?: string, tracking?: string | null): string[];
export declare function resolveGitLabProjectsFromDirectory(directory: string, instance: string, explicitRemote?: string, dependencies?: GitLabProjectDependencies): Promise<GitLabDirectoryProjects>;

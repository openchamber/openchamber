import type { SettingsDocument } from '../settings/settings-helpers.js';
export type ReadProviderRemote = (directory: string, provider: string, instance: string) => Promise<{
    remote: string;
    sshUrl: string | null;
} | null>;
export declare const CLEANUP_GRACE_MS: number;
interface PullRequestCheckout {
    directory: string;
    branch: string;
    repository: string;
    projects: string[];
    provider: string;
    instance: string;
    readProviderRemote: ReadProviderRemote | undefined;
}
export declare const cleanupProjectsOf: (settings: SettingsDocument | null) => string[] | null;
export declare function isPullRequestWorktree({ directory, branch, repository, projects, provider, instance, readProviderRemote }: PullRequestCheckout): Promise<boolean>;
export declare function cleanupMayArchive({ readSettings, head, ...checkout }: Pick<PullRequestCheckout, 'directory' | 'provider' | 'instance' | 'readProviderRemote'> & {
    readSettings: () => Promise<SettingsDocument | null>;
    head: {
        branch: string;
        repository: string;
    } | undefined;
}): Promise<boolean>;
export {};

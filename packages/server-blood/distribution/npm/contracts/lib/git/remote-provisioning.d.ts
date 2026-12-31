import type { GitCommandResult } from './service-contracts.js';
interface RemoteProvisioningDependencies {
    runGitCommand(cwd: string, args: string[]): Promise<GitCommandResult>;
    runGitCommandOrThrow(cwd: string, args: string[], fallbackMessage?: string): Promise<GitCommandResult>;
}
export declare const createRemoteProvisioning: ({ runGitCommand, runGitCommandOrThrow }: RemoteProvisioningDependencies) => {
    networkRemoteName: (primaryWorktree: string, remoteName: string) => Promise<string>;
    withRemoteProvisioningQueue: <Result>(primaryWorktree: string, remoteName: string, task: () => Promise<Result>) => Promise<Result>;
    isSameRemoteUrl: (primaryWorktree: string, effectiveUrl: string, url: string) => Promise<boolean>;
    ensureRemoteWithUrlUnlocked: (primaryWorktree: string, remoteName: string, remoteUrl: string) => Promise<void>;
    ensureRemoteWithUrl: (primaryWorktree: string, remoteName: string, remoteUrl: string) => Promise<void>;
    captureRemoteUrl: (primaryWorktree: string, remoteName: string) => Promise<{
        exists: boolean;
        url: string;
    }>;
    restoreProvisionedRemote: (primaryWorktree: string, remoteName: string, provisionedUrl: string, previous: {
        exists: boolean;
        url: string;
    }) => Promise<void>;
};
export {};

import { type StartGit } from '../git-process/index.js';
import { type ManagedGitAccounts } from '../git/remote-credential.js';
export type ResolvedAddress = {
    address: string;
    family: 4 | 6;
};
export type AddressLookup = (hostname: string, options: {
    all: true;
}) => Promise<Array<{
    address: string;
    family?: number;
}>>;
type GitOptions = {
    gitBinary?: string | undefined;
    cwd?: string;
    timeoutMs?: number | undefined;
    capture?: boolean;
    env?: NodeJS.ProcessEnv | undefined;
    baseEnv?: NodeJS.ProcessEnv | undefined;
    spawnImpl?: StartGit;
};
type GitResult = {
    ok: true;
    stdout: string;
} | {
    ok: false;
    stderr?: string;
};
export type GuestGitAccounts = ManagedGitAccounts;
type NetworkOptions = {
    gitIdentityId?: string | undefined;
    gitAccounts?: GuestGitAccounts | undefined;
    timeoutMs?: number | undefined;
};
export type GuestGitNetwork = {
    args: string[];
    env?: NodeJS.ProcessEnv;
    baseEnv?: NodeJS.ProcessEnv;
    release?: () => Promise<void>;
};
type CloneOptions = NetworkOptions & GitOptions & {
    ref?: string | undefined;
    commit?: string | undefined;
};
export type CloneResult = {
    ok: true;
} | {
    ok: false;
    code: 'clone-failed' | 'clone-auth-failed';
};
export declare const isAllowedInstallHost: (hostname: string) => boolean;
export declare const resolveInstallAddresses: (hostname: string, lookup?: AddressLookup) => Promise<ResolvedAddress[] | null>;
export declare const isHttpsZipUrl: (value: string) => boolean;
export declare const isGitRef: (value: string) => boolean;
export declare const parseGitInstallUrl: (value: string) => {
    url: string;
    ref: string;
} | {
    ref?: undefined;
    url: string;
} | null;
export declare const runGit: (args: string[], { gitBinary, cwd, timeoutMs, capture, env, baseEnv, spawnImpl }?: GitOptions) => Promise<GitResult>;
export declare const prepareGuestGitNetwork: (source: string, { gitIdentityId, gitAccounts, timeoutMs }?: NetworkOptions) => Promise<GuestGitNetwork | null>;
export declare const runGitNetwork: (args: string[], options: GitOptions) => Promise<GitResult>;
export declare const isGitAuthFailure: (stderr: string | undefined) => boolean;
export declare const cloneGitRepository: (source: string, dest: string, { gitBinary, timeoutMs, ref, commit, gitIdentityId, gitAccounts }?: CloneOptions) => Promise<CloneResult>;
export {};

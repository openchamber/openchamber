import { type ManagedGitAccounts, type RemoteCredential } from '../git/remote-credential.js';
import type { SatelliteGit } from '../node-self/satellite.js';
declare let leaseCredential: ((remoteUrl: string, cwd: string, base: NodeJS.ProcessEnv, timeoutMs: number) => Promise<RemoteCredential | null>) | null;
export declare const shareSatelliteCredentials: (lease: typeof leaseCredential) => void;
export declare const configureSatelliteCredentials: (accounts: ManagedGitAccounts, readSettings: () => Promise<{
    defaultGitIdentityId?: unknown;
}>) => void;
export declare const satelliteGit: SatelliteGit;
export {};

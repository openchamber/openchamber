import { type createGitIdentityStore } from '../../git/identity-storage.js';
import type { createSourceControlAuthStore } from '../../source-control/auth-storage.js';
import type { SyncAdapter } from '../contracts.js';
import type { AccountSyncServices } from './services.js';
import type { ConfigSyncStore } from './config-values.js';
type Options = Pick<AccountSyncServices, 'dataDir' | 'homeDir' | 'environmentStore' | 'projectIdentityRuntime' | 'watchCredentials'> & {
    identities: ReturnType<typeof createGitIdentityStore>;
    sourceControl: ReturnType<typeof createSourceControlAuthStore>;
    config: ConfigSyncStore;
};
type SecretsAdapter = SyncAdapter & {
    machineBound(): string[];
};
export declare const createSecretsAdapter: ({ dataDir, homeDir, environmentStore, projectIdentityRuntime, watchCredentials, identities, sourceControl, config, }: Options) => SecretsAdapter;
export {};

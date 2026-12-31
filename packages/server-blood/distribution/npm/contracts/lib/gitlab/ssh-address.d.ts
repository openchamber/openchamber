import { ownedOriginInstance } from '../source-control/origin-instance.js';
import { ownedSshInstance } from '../source-control/ssh-url.js';
import { resolveGitLabProjectsFromDirectory } from './repo.js';
import type { createSourceControlAuthStore } from '../source-control/auth-storage.js';
import type { ProviderSession } from '../source-control/provider-contract.js';
type Store = ReturnType<ReturnType<typeof createSourceControlAuthStore>['section']>;
type ResolveProjects = typeof resolveGitLabProjectsFromDirectory;
export declare const rememberSessionSshUrl: (session: ProviderSession, sshUrl: string | null | undefined) => ProviderSession;
export declare const projectResolverFor: (session: ProviderSession, resolve?: ResolveProjects) => ResolveProjects;
export declare const gitlabSshAddressAuth: (store: Store) => Readonly<{
    readSshUrl: ({ instance }: {
        instance: string;
    }) => Promise<string | null>;
    listSshHosts: () => Promise<{
        instance: string;
        sshUrl: string;
    }[]>;
    setSshUrl: ({ instance, sshUrl }: {
        instance: string;
        sshUrl: string | null;
    }) => Promise<{
        sshUrl: string | null;
    }>;
    ownsHost: (input: Parameters<typeof ownedOriginInstance>[0] & Parameters<typeof ownedSshInstance>[0]) => string | null;
}>;
export {};

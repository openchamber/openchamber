import { ownedOriginInstance } from '../source-control/origin-instance.js';
import { normalizeSshUrl, ownedSshInstance } from '../source-control/ssh-url.js';
import { gitlabDescriptor } from './descriptor.js';
import { resolveGitLabProjectsFromDirectory } from './repo.js';
import type { createSourceControlAuthStore } from '../source-control/auth-storage.js';
import type { ProviderSession } from '../source-control/provider-contract.js';

type Store = ReturnType<ReturnType<typeof createSourceControlAuthStore>['section']>;
type ResolveProjects = typeof resolveGitLabProjectsFromDirectory;

const sessionSshUrls = new WeakMap<ProviderSession, string | null>();

export const rememberSessionSshUrl = (session: ProviderSession, sshUrl: string | null | undefined) => {
  sessionSshUrls.set(session, sshUrl ?? null);
  return session;
};

export const projectResolverFor = (session: ProviderSession, resolve: ResolveProjects = resolveGitLabProjectsFromDirectory): ResolveProjects =>
  (directory, instance, remote, dependencies = {}) => resolve(directory, instance, remote, { ...dependencies, sshUrl: sessionSshUrls.get(session) ?? null });

const invalidSshUrl = (message: string) => Object.assign(new Error(message), {
  sourceControlResponse: { status: 400, body: { error: message, code: 'INVALID_SSH_URL' } },
});

export const gitlabSshAddressAuth = (store: Store) => Object.freeze({
  readSshUrl: async ({ instance }: { instance: string }) => (await store.readInstance(instance)).sshUrl ?? null,
  listSshHosts: async () => Object.entries(await store.listSshUrls()).map(([instance, sshUrl]) => ({ instance, sshUrl })),
  setSshUrl: async ({ instance, sshUrl }: { instance: string; sshUrl: string | null }) => {
    let normalized;
    try { normalized = normalizeSshUrl(sshUrl, { label: gitlabDescriptor.label }); }
    catch (error) { throw invalidSshUrl(error instanceof Error ? error.message : 'Invalid SSH URL'); }
    await store.setSshUrl(instance, normalized);
    return { sshUrl: normalized };
  },
  ownsHost: (input: Parameters<typeof ownedOriginInstance>[0] & Parameters<typeof ownedSshInstance>[0]) => ownedOriginInstance(input)
    ?? ownedSshInstance(input),
});

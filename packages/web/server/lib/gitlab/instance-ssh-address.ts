import { ownedOriginInstance, ownedSshInstance } from '../source-control/origin-instance.js';
import { normalizeSshUrl, parseSshUrl } from '../source-control/ssh-url.js';
import { isString } from './validation.js';
import { resolveGitLabProjectsFromDirectory } from './repo.js';
import type { GitLabResourceOptions } from './resources.js';
import type { ProviderSession } from '../source-control/provider-contract.js';
import type { createSourceControlAuthStore } from '../source-control/auth-storage.js';

type Store = ReturnType<ReturnType<typeof createSourceControlAuthStore>['section']>;
export interface Instance { instance: string }
export interface SshHostEntry { instance: string; sshUrl: string }

const sessionSshUrls = new WeakMap<ProviderSession, string | null>();

const isSshUrlFailure = (value: unknown): value is { message: string } => (
  value instanceof Error && isString(value.message) && value.message.length > 0
);

const invalidSshUrl = (message: string) => Object.assign(new Error(message), {
  sourceControlResponse: { status: 400, body: { error: message, code: 'INVALID_SSH_URL' } },
});

export function createGitLabInstanceSshAddressAuth(store: Store) {
  const readSshUrl = async ({ instance }: Instance) => (await store.readInstance(instance)).sshUrl ?? null;
  const listSshHosts = async (): Promise<SshHostEntry[]> => (
    store.listSshUrls instanceof Function
      ? Object.entries(await store.listSshUrls()).map(([instance, sshUrl]) => ({ instance, sshUrl }))
      : []
  );
  const setSshUrl = async ({ instance, sshUrl }: Instance & { sshUrl: string | null }) => {
    let normalized: string | null;
    try {
      normalized = normalizeSshUrl(sshUrl, { label: 'GitLab' });
    } catch (error) {
      throw invalidSshUrl(isSshUrlFailure(error) ? error.message : 'Invalid SSH URL');
    }
    await store.setSshUrl(instance, normalized);
    return { sshUrl: normalized };
  };
  const ownsHost = (input: Parameters<typeof ownedOriginInstance>[0] & {
    sshPort?: number;
    knownSshHosts?: SshHostEntry[];
  }) => ownedOriginInstance(input) ?? ownedSshInstance({ ...input, parseSshUrl });

  return Object.freeze({ readSshUrl, listSshHosts, setSshUrl, ownsHost });
}

export const withInstanceSshUrl = (session: ProviderSession, sshUrl: string | null) => {
  sessionSshUrls.set(session, sshUrl);
  return session;
};

export const gitLabResourceOptions = (options: GitLabResourceOptions, session: ProviderSession): GitLabResourceOptions => {
  const sshUrl = sessionSshUrls.get(session) ?? null;
  const resolveProjects = options.resolveProjects ?? resolveGitLabProjectsFromDirectory;
  return {
    ...options,
    resolveProjects: (directory, instance, remote, dependencies) => resolveProjects(directory, instance, remote, { ...dependencies, sshUrl }),
  };
};

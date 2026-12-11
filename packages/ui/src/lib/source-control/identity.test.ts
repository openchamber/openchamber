import { describe, expect, test } from 'bun:test';
import type { GitRemote, SourceControlBindingRead, SourceControlIdentity } from '@/lib/api/types';
import { gitIdentityProfileSchema, identityTransport } from '@/lib/api/git-identity';
import {
  getBoundSourceControlReadContexts,
  getSourceControlBaseUrl,
  mergeIncompleteSourceControlPage,
  resolveSourceControlIdentity,
  resolveSourceControlTarget,
  gitRemoteHost,
  isSshRemoteUrl,
  proposeIdentityForHost,
  selectableIdentities,
  identityDisplayName,
  identityAccountConnected,
  buildManagedAccountOptions,
  accountUsableByIdentity,
  unavailableAccountReason,
  activeIdentityFor,
  remoteTraits,
  accountReachesRemote,
  instanceHost,
  defaultSourceControlIdentities,
  gitRemoteOf,
  withRepositorySshHostNames,
} from './identity';
import { acmeDescriptor, githubLikeDescriptor, gitlabLikeDescriptor } from './providers/descriptor.fixture';

const remote = (url: string): GitRemote => ({ name: 'origin', fetchUrl: url, pushUrl: url });
const defaults = defaultSourceControlIdentities([githubLikeDescriptor(), gitlabLikeDescriptor(), acmeDescriptor()]);

const repository = {
  repositoryId: 'repo-one',
  configRevision: 'config-one',
  bare: false,
  remotes: [{ name: 'origin', fetch: { displayUrl: 'https://github.com/team/repo', fingerprint: 'fetch' },
    push: { displayUrl: 'https://github.com/team/repo', fingerprint: 'push' } }],
};

const bindingRead = (status: 'bound' | 'needs-attention' | 'missing'): SourceControlBindingRead => {
  if (status === 'missing') return { status, repository, revision: 0, binding: null };
  return {
    status,
    repository,
    revision: 3,
    binding: {
      repositoryId: repository.repositoryId,
      revision: 3,
      providers: [{ provider: 'github', instance: 'github.com', accountId: 'github.com#7', primaryRemote: 'origin',
        readiness: status === 'bound' ? 'ready' : 'account-unavailable', endpoint: repository.remotes[0].fetch }],
      remotes: [],
      auxiliary: [],
      state: status === 'bound' ? 'bound' : 'needs-attention',
      configRevision: repository.configRevision,
    },
  };
};

describe('source-control identity resolution', () => {
  test('recognizes each provider\'s default instance and skips providers without one', () => {
    expect(defaults).toEqual([{ provider: 'github', instance: 'github.com' }, { provider: 'gitlab', instance: 'https://gitlab.com' }]);
  });

  test('recognizes GitLab.com HTTPS and SSH remotes', () => {
    const expected = { provider: 'gitlab', instance: 'https://gitlab.com' };
    expect(resolveSourceControlIdentity(remote('https://gitlab.com/team/repo.git'), defaults)).toEqual(expected);
    expect(resolveSourceControlIdentity(remote('git@gitlab.com:team/repo.git'), defaults)).toEqual(expected);
    // Without the provider's default instance nothing names gitlab.com.
    expect(resolveSourceControlIdentity(remote('git@gitlab.com:team/repo.git'), [])).toBeNull();
  });

  test('matches a known self-managed instance by remote host', () => {
    const identity = { provider: 'gitlab', instance: 'https://gitlab.example.com' } satisfies SourceControlIdentity;
    expect(resolveSourceControlIdentity(remote('ssh://git@gitlab.example.com/team/repo.git'), [identity])).toBe(identity);
  });

  test('matches a self-managed instance from an SSH remote on another port', () => {
    const identity = { provider: 'gitlab', instance: 'https://gitlab.example.com' } satisfies SourceControlIdentity;
    for (const url of ['ssh://git@gitlab.example.com:2222/team/repo.git', 'ssh://git@gitlab.example.com:22/team/repo.git']) {
      expect(resolveSourceControlIdentity(remote(url), [identity, { ...identity }])).toBe(identity);
    }
    // The web port and the SSH port are unrelated.
    const onWebPort = { provider: 'gitlab', instance: 'https://gitlab.example.com:8443' } satisfies SourceControlIdentity;
    expect(resolveSourceControlIdentity(remote('git@gitlab.example.com:team/repo.git'), [onWebPort])).toBe(onWebPort);
  });

  test('keeps the port of HTTPS remotes, other hosts and separate SSH addresses', () => {
    const identity = { provider: 'gitlab', instance: 'https://gitlab.example.com' } satisfies SourceControlIdentity;
    expect(resolveSourceControlIdentity(remote('https://gitlab.example.com:8443/team/repo.git'), [identity])).toBeNull();
    expect(resolveSourceControlIdentity(remote('ssh://git@other.example.com:2222/team/repo.git'), [identity])).toBeNull();
    expect(resolveSourceControlIdentity(remote('ssh://git@gitlab.example.com.:2222/team/repo.git'), [identity])).toBeNull();
    const gitea = { provider: 'gitea', instance: 'https://gitea.example.com', instanceSshUrl: 'ssh://gitea.example.com:2222' } satisfies SourceControlIdentity;
    expect(resolveSourceControlIdentity(remote('ssh://git@gitea.example.com:2200/team/repo.git'), [gitea])).toBeNull();
  });

  test('an SSH remote on a host two instances share names neither', () => {
    const first = { provider: 'gitlab', instance: 'https://gitlab.example.com:8443' } satisfies SourceControlIdentity;
    const second = { provider: 'gitlab', instance: 'https://gitlab.example.com:9443' } satisfies SourceControlIdentity;
    expect(resolveSourceControlIdentity(remote('ssh://git@gitlab.example.com:2222/team/repo.git'), [first, second])).toBeNull();
  });

  test('recognizes GitHub and rejects unknown hosts', () => {
    const expected = { provider: 'github', instance: 'github.com' };
    expect(resolveSourceControlIdentity(remote('git@github.com:team/repo.git'), defaults)).toEqual(expected);
    expect(resolveSourceControlIdentity(remote('git@example.com:team/repo.git'), defaults)).toBeNull();
  });

  test('strict target resolution rejects unknown and ambiguous remotes', () => {
    expect(resolveSourceControlTarget([remote('git@example.com:team/repo.git')], [])).toBeNull();

    const upstream = { ...remote('https://github.com/team/repo.git'), name: 'upstream' };
    const origin = { ...remote('https://gitlab.com/team/repo.git'), name: 'origin' };
    expect(resolveSourceControlTarget([upstream, origin], defaults)).toBeNull();
  });

  test('matches a remote on an instance\'s separate SSH address', () => {
    const identity = { provider: 'gitea', instance: 'https://gitea.example.com', instanceSshUrl: 'ssh://giteassh.example.com:2222' } satisfies SourceControlIdentity;
    expect(resolveSourceControlIdentity(remote('ssh://git@giteassh.example.com:2222/team/repo.git'), [identity])).toBe(identity);
    expect(resolveSourceControlIdentity(remote('https://gitea.example.com/team/repo.git'), [identity])).toBe(identity);
    expect(resolveSourceControlIdentity(remote('git@giteassh.example.com:team/repo.git'), [identity])).toBeNull();
    expect(resolveSourceControlIdentity(remote('ssh://git@giteassh.example.com:2200/team/repo.git'), [identity])).toBeNull();
  });

  test('matches a remote on an SSH alias by the host the server resolved it to', () => {
    const expected = { provider: 'github', instance: 'github.com' };
    const aliased = { ...remote('git@gh-work:team/repo.git'), sshHostName: 'github.com' };
    expect(resolveSourceControlIdentity(aliased, defaults)).toEqual(expected);
    expect(resolveSourceControlIdentity({ ...aliased, sshHostName: 'example.invalid' }, defaults)).toBeNull();
    expect(resolveSourceControlIdentity(remote('git@gh-work:team/repo.git'), defaults)).toBeNull();
    expect(resolveSourceControlIdentity({ ...remote('gh-work:team/repo.git'), sshHostName: 'github.com' }, defaults)).toEqual(expected);
  });

  test('carries a resolved alias host only onto the same remote addresses', () => {
    const read = { remotes: [{ name: 'origin', sshHostName: 'github.com',
      fetch: { displayUrl: 'git@gh-work:team/repo.git', fingerprint: 'f' }, push: { displayUrl: 'git@gh-work:team/repo.git', fingerprint: 'p' } }] };
    const origin = { name: 'origin', fetchUrl: 'git@gh-work:team/repo.git', pushUrl: 'git@gh-work:team/repo.git' };
    expect(withRepositorySshHostNames([origin], read)).toEqual([{ ...origin, sshHostName: 'github.com' }]);
    const moved = { ...origin, fetchUrl: 'git@gh-other:team/repo.git', pushUrl: 'git@gh-other:team/repo.git' };
    expect(withRepositorySshHostNames([moved], read)).toEqual([moved]);
    expect(gitRemoteOf(read.remotes[0])).toEqual({ ...origin, sshHostName: 'github.com' });
  });

  test('normalizes the default SSH port on a separate SSH address', () => {
    const identity = { provider: 'gitea', instance: 'https://gitea.example.com', instanceSshUrl: 'ssh://giteassh.example.com' } satisfies SourceControlIdentity;
    for (const url of ['git@giteassh.example.com:team/repo.git', 'ssh://git@giteassh.example.com/team/repo.git', 'ssh://git@GITEASSH.example.com:22/team/repo.git']) {
      expect(resolveSourceControlIdentity(remote(url), [identity])).toBe(identity);
    }
  });

  test('does not recognize HTTPS on an instance\'s SSH-only host', () => {
    for (const port of ['', ':443', ':2222']) {
      const identity = { provider: 'gitea', instance: 'https://gitea.example.com', instanceSshUrl: `ssh://giteassh.example.com${port}` } satisfies SourceControlIdentity;
      expect(resolveSourceControlIdentity(remote(`https://giteassh.example.com${port}/team/repo.git`), [identity])).toBeNull();
    }
  });

  test('matches self-managed instances by host and port', () => {
    const first = { provider: 'gitlab', instance: 'https://gitlab.example.com:8443' } satisfies SourceControlIdentity;
    const second = { provider: 'gitlab', instance: 'https://gitlab.example.com:9443' } satisfies SourceControlIdentity;
    expect(resolveSourceControlTarget(
      [remote('ssh://git@gitlab.example.com:9443/team/repo.git')],
      [first, second],
    )?.identity).toBe(second);
  });

  test('normalizes provider instances for browser links', () => {
    expect(getSourceControlBaseUrl({ instance: 'github.com' })).toBe('https://github.com');
    expect(getSourceControlBaseUrl({ instance: 'https://gitlab.example.com' })).toBe('https://gitlab.example.com');
  });
});

describe('source-control binding read contexts', () => {
  test('a valid binding provides the exact account, remote and revision', () => {
    expect(getBoundSourceControlReadContexts(bindingRead('bound'), '/repo')).toEqual([{
      provider: 'github', instance: 'github.com', accountId: 'github.com#7', primaryRemote: 'origin',
      directory: '/repo', repositoryId: 'repo-one', bindingRevision: 3,
    }]);
  });

  test('missing and needs-attention bindings grant no read authority when nobody is signed in', () => {
    for (const status of ['missing', 'needs-attention'] as const) {
      expect(getBoundSourceControlReadContexts(bindingRead(status), '/repo')).toEqual([]);
    }
  });

  test('an unbound repository is read with the current account of the host its remote points at', () => {
    const active = (identity: SourceControlIdentity) => (identity.provider === 'github' ? 'github.com#current' : null);
    expect(getBoundSourceControlReadContexts(bindingRead('missing'), '/repo', active, defaults)).toEqual([{
      provider: 'github', instance: 'github.com', accountId: 'github.com#current', primaryRemote: 'origin',
      directory: '/repo', repositoryId: 'repo-one', bindingRevision: 0,
    }]);
    // A bound account that is gone (signed out, or signed in again as a new
    // credential) gives the host back to the account signed in there now.
    expect(getBoundSourceControlReadContexts(bindingRead('needs-attention'), '/repo', active, defaults).map((context) => context.accountId))
      .toEqual(['github.com#current']);
    // A host the binding answers for keeps its bound account.
    expect(getBoundSourceControlReadContexts(bindingRead('bound'), '/repo', active, defaults).map((context) => context.accountId)).toEqual(['github.com#7']);
  });

  test('reads an unbound repository on a loopback instance with a port through its connected account', () => {
    const url = 'http://127.0.0.1:3390/alice/app.git';
    const read: SourceControlBindingRead = {
      status: 'missing',
      repository: { ...repository, remotes: [{ name: 'origin', fetch: { displayUrl: url, fingerprint: 'fetch' }, push: { displayUrl: url, fingerprint: 'push' } }] },
      revision: 0,
      binding: null,
    };
    const gitea: SourceControlIdentity = { provider: 'gitea', instance: 'http://127.0.0.1:3390' };
    const active = (identity: SourceControlIdentity) => identity.provider === 'gitea' ? 'gitea#1' : null;
    expect(getBoundSourceControlReadContexts(read, '/repo', active, [...defaults, gitea])).toEqual([{
      directory: '/repo', repositoryId: 'repo-one', provider: 'gitea', instance: 'http://127.0.0.1:3390', accountId: 'gitea#1', bindingRevision: 0, primaryRemote: 'origin',
    }]);
  });

  test('reads an unbound repository on a self-managed GitLab SSH port through its connected account', () => {
    const url = 'ssh://git@gitlab.example.com:2222/team/repo.git';
    const read: SourceControlBindingRead = {
      status: 'missing',
      repository: { ...repository, remotes: [{ name: 'origin', fetch: { displayUrl: url, fingerprint: 'fetch' }, push: { displayUrl: url, fingerprint: 'push' } }] },
      revision: 0,
      binding: null,
    };
    const gitlab: SourceControlIdentity = { provider: 'gitlab', instance: 'https://gitlab.example.com' };
    const active = (identity: SourceControlIdentity) => identity.instance === gitlab.instance ? 'gitlab#1' : null;
    expect(getBoundSourceControlReadContexts(read, '/repo', active, [...defaults, gitlab])).toEqual([{
      directory: '/repo', repositoryId: 'repo-one', provider: 'gitlab', instance: 'https://gitlab.example.com', accountId: 'gitlab#1', bindingRevision: 0, primaryRemote: 'origin',
    }]);
  });
});

describe('activeIdentityFor', () => {
  const author = { userName: 'Ada', userEmail: 'ada@example.com' };
  const system = { id: 'global', name: 'System', ...author };
  const github = { id: 'gh', name: 'ada', ...author, account: { accountId: 'github.com#1' } };
  const other = { id: 'other', name: 'other', userName: 'Ada', userEmail: 'other@example.com', account: { accountId: 'github.com#2' } };
  const fromAuthor = (value: { userName: string; userEmail: string }) => ({ id: 'local', name: value.userName, ...value });

  test('lets the binding decide between identities that share an author', () => {
    // Bound to the account: the account identity, even though System signs the same.
    expect(activeIdentityFor([github, other], system, author, fromAuthor, 'github.com#1')).toBe(github);
    // Bound to no account: the machine's own identity when the author is its own.
    expect(activeIdentityFor([github, other], system, author, fromAuthor, null)).toBe(system);
    // Binding unknown: the stored identity, as before.
    expect(activeIdentityFor([github, other], system, author, fromAuthor)).toBe(github);
    // An author no identity carries is shown as itself whatever the binding says.
    expect(activeIdentityFor([other], system, { userName: 'Bob', userEmail: 'bob@example.com' }, fromAuthor, null)?.id).toBe('local');
  });
});

describe('partial source-control pages', () => {
  const item = (projectId: string, number: number) => ({ project: { id: projectId }, number });

  test('preserves only failed project items missing from the next page', () => {
    const retained = item('upstream/repo', 2);
    const replaced = item('upstream/repo', 3);
    const staleComplete = item('owner/repo', 4);
    const nextReplacement = item('upstream/repo', 3);
    const freshComplete = item('owner/repo', 5);

    expect(mergeIncompleteSourceControlPage(
      [retained, replaced, staleComplete],
      {
        items: [nextReplacement, freshComplete],
        page: 1,
        hasMore: false,
        incompleteProjectIds: ['upstream/repo'],
      },
    )).toEqual([nextReplacement, freshComplete, retained]);
  });

  test('accepts an authoritative empty page when every project completed', () => {
    expect(mergeIncompleteSourceControlPage(
      [item('owner/repo', 1)],
      { items: [], page: 1, hasMore: false },
    )).toEqual([]);
  });
});

describe('gitRemoteHost', () => {
  test('reads the host from https and scp-like remotes alike', () => {
    expect(gitRemoteHost('https://github.com/team/repo.git')).toBe('github.com');
    expect(gitRemoteHost('https://GitLab.example.com:8443/team/repo.git')).toBe('gitlab.example.com');
    expect(gitRemoteHost('git@github.com:team/repo.git')).toBe('github.com');
    expect(gitRemoteHost('ssh://git@gitlab.example.com/team/repo.git')).toBe('gitlab.example.com');
    expect(gitRemoteHost('  git@GitHub.com:team/repo.git  ')).toBe('github.com');
  });

  test('returns null when there is no host to read', () => {
    expect(gitRemoteHost('')).toBeNull();
    expect(gitRemoteHost('   ')).toBeNull();
    expect(gitRemoteHost('team/repo.git')).toBeNull();
    expect(gitRemoteHost('not a url')).toBeNull();
  });
});

describe('isSshRemoteUrl', () => {
  test('recognises explicit and scp-like SSH remotes', () => {
    expect(isSshRemoteUrl('ssh://git@github.com/team/repo.git')).toBe(true);
    expect(isSshRemoteUrl('git@github.com:team/repo.git')).toBe(true);
    expect(isSshRemoteUrl('  gitlab.example.com:team/repo.git  ')).toBe(true);
  });

  test('does not mistake an HTTPS remote for the scp-like form', () => {
    // `https:` also reads as `<word>:<rest>`, which is why the scheme is checked.
    expect(isSshRemoteUrl('https://github.com/team/repo.git')).toBe(false);
    expect(isSshRemoteUrl('http://gitlab.example.com:8080/team/repo.git')).toBe(false);
    expect(isSshRemoteUrl('')).toBe(false);
  });
});

describe('gitIdentityProfileSchema', () => {
  const signature = { id: 'work', name: 'Work', userName: 'Ada', userEmail: 'ada@example.com' };
  const account = { provider: 'github', instance: 'github.com', accountId: 'occred:v1:github:one:r1' } as const;

  test('reads an identity written before identities carried a transport as System Git', () => {
    const parsed = gitIdentityProfileSchema.parse(signature);
    expect(identityTransport(parsed)).toBe('system');
    expect(parsed.account ?? null).toBeNull();
  });

  test('accepts an account, an SSH key, and an SSH key that still names an account', () => {
    expect(gitIdentityProfileSchema.parse({ ...signature, account, transport: 'account' }).account).toEqual(account);
    const ssh = gitIdentityProfileSchema.parse({
      ...signature, transport: 'ssh', sshCredentialId: 'ocgit:v1:ssh:key', account,
    });
    expect(identityTransport(ssh)).toBe('ssh');
    expect(ssh.account).toEqual(account);
  });

  test('refuses a transport its credentials cannot serve', () => {
    expect(() => gitIdentityProfileSchema.parse({ ...signature, transport: 'account' })).toThrow();
    expect(() => gitIdentityProfileSchema.parse({ ...signature, transport: 'ssh' })).toThrow();
    expect(() => gitIdentityProfileSchema.parse({ ...signature, transport: 'system', sshCredentialId: 'k' })).toThrow();
  });
});

describe('proposeIdentityForHost', () => {
  const github = { id: 'gh', account: { instance: 'github.com' } };
  const gitlab = { id: 'gl', account: { instance: 'https://gitlab.com' } };
  const plain = { id: 'plain', account: null };

  test('offers the identity that already names an account on the host', () => {
    expect(proposeIdentityForHost([plain, gitlab, github], 'github.com')?.id).toBe('gh');
    expect(proposeIdentityForHost([plain, github, gitlab], 'gitlab.com')?.id).toBe('gl');
  });

  test('falls back to the default identity, then to System, and never to a guess', () => {
    const system = { id: 'global', account: null };
    expect(proposeIdentityForHost([plain, github], 'gitlab.com', 'plain')?.id).toBe('plain');
    expect(proposeIdentityForHost([plain, github], 'gitlab.com')).toBeNull();
    expect(proposeIdentityForHost([plain, github], null, 'missing')).toBeNull();
    expect(proposeIdentityForHost([system, plain, github], 'gitlab.com')?.id).toBe('global');
    expect(proposeIdentityForHost([system, plain, github], 'gitlab.com', 'plain')?.id).toBe('plain');
    // A host match wins over the default: it answers a question the default cannot.
    expect(proposeIdentityForHost([plain, github], 'github.com', 'plain')?.id).toBe('gh');
  });

  test('offers an identity whose instance has a separate SSH address', () => {
    const gitea = { id: 'gitea', account: { instance: 'https://gitea.example.com' } };
    expect(proposeIdentityForHost([plain, gitea], 'giteassh.example.com', undefined, {
      'https://gitea.example.com': 'ssh://giteassh.example.com',
    })?.id).toBe('gitea');
  });
});

describe('remoteTraits and instanceHost', () => {
  test('reads what a remote allows', () => {
    expect(remoteTraits('https://gitlab.com/team/repo.git')).toEqual({ host: 'gitlab.com', https: true, ssh: false });
    expect(remoteTraits('git@github.com:team/repo.git')).toEqual({ host: 'github.com', https: false, ssh: true, sshPort: 22 });
    expect(remoteTraits('ssh://git@private.gitlab.example/team/repo.git')).toEqual({ host: 'private.gitlab.example', https: false, ssh: true, sshPort: 22 });
    expect(remoteTraits('ssh://git@private.gitlab.example:2222/team/repo.git')).toEqual({ host: 'private.gitlab.example', https: false, ssh: true, sshPort: 2222 });
    expect(remoteTraits('  ')).toEqual({ host: null, https: false, ssh: false });
    expect(remoteTraits('http://192.168.1.20:3000/team/repo.git')).toEqual({ host: '192.168.1.20', https: false, ssh: false, httpOrigin: 'http://192.168.1.20:3000' });
  });

  test('offers an account for clone over HTTPS, or over plain HTTP only on its exact private origin', () => {
    const lan = 'http://192.168.1.20:3000';
    expect(accountReachesRemote(lan, 'http://192.168.1.20:3000/team/repo.git')).toBe(true);
    expect(accountReachesRemote(lan, 'http://192.168.1.20:3001/team/repo.git')).toBe(false);
    expect(accountReachesRemote(lan, 'http://192.168.1.21:3000/team/repo.git')).toBe(false);
    expect(accountReachesRemote('https://gitea.example.com', 'http://gitea.example.com/team/repo.git')).toBe(false);
    expect(accountReachesRemote('http://93.184.216.34', 'http://93.184.216.34/team/repo.git')).toBe(false);
    expect(accountReachesRemote('https://gitea.example.com', 'https://gitea.example.com/team/repo.git')).toBe(true);
  });

  test('reads a provider instance whether stored bare or as a URL', () => {
    expect(instanceHost('github.com')).toBe('github.com');
    expect(instanceHost('https://gitlab.com')).toBe('gitlab.com');
    expect(instanceHost('https://private.gitlab.example:8443')).toBe('private.gitlab.example');
  });
});

describe('selectableIdentities', () => {
  const complete = (profile: { id: string }) => profile.id.startsWith('ok');
  const system = { id: 'global' };

  test('always offers the system identity and only complete stored ones', () => {
    expect(selectableIdentities([{ id: 'ok-one' }, { id: 'bad' }], system, complete).map((i) => i.id))
      .toEqual(['global', 'ok-one']);
    // Without a system identity the list is what is complete, and nothing else.
    expect(selectableIdentities([{ id: 'ok-one' }, { id: 'bad' }], null, complete).map((i) => i.id))
      .toEqual(['ok-one']);
    // A stored record that took the system id cannot displace the discovered one.
    expect(selectableIdentities([{ id: 'global' }], system, () => true).map((i) => i.id)).toEqual(['global']);
    expect(selectableIdentities([{ id: 'global' }], system, () => true)[0]).toBe(system);
  });
});

describe('identityDisplayName', () => {
  test('names the system identity by the product, and every other by its record', () => {
    const t = () => 'System identity';
    expect(identityDisplayName({ id: 'global', name: 'Ada Lovelace' }, t)).toBe('System identity');
    expect(identityDisplayName({ id: 'work', name: 'Work' }, t)).toBe('Work');
    expect(identityDisplayName(null, t)).toBe('');
  });
});

describe('identityAccountConnected', () => {
  const account = { provider: 'github', instance: 'github.com', accountId: 'occred:v1:github:one:r1' } as const;
  const identity = { account };

  test('keeps an identity whose credential is connected, and drops one whose account was removed', () => {
    expect(identityAccountConnected(identity, () => [account.accountId])).toBe(true);
    expect(identityAccountConnected(identity, () => ['occred:v1:github:other:r1'])).toBe(false);
    expect(identityAccountConnected(identity, () => [])).toBe(false);
  });

  test('an instance that has not been read yet is not treated as disconnected', () => {
    expect(identityAccountConnected(identity, () => null)).toBe(true);
    // The System identity names no account, so there is nothing to check.
    expect(identityAccountConnected({ account: null }, () => [])).toBe(true);
  });
});

const github = githubLikeDescriptor();
const gitlab = gitlabLikeDescriptor();
github.auth = { ...github.auth, cliTransport: true };
gitlab.auth = { ...gitlab.auth, cliTransport: false };

describe('buildManagedAccountOptions', () => {
  const identity = { provider: 'gitlab', instance: 'https://gitlab.com' } as const;
  const account = (id: string, providerUserId: string, current: boolean) => ({
    id, providerUserId, current, status: 'valid', source: 'pat', credentialId: id, credentialRevision: 1,
    providerUserStatus: 'available',
    user: { id: 'gitlab-7', username: 'ada', provider: 'gitlab', instance: 'https://gitlab.com' },
  } as const);

  test('offers one option per person, preferring the current credential', () => {
    const options = buildManagedAccountOptions(identity, gitlab, [
      account('occred:v1:gitlab:old:r1', 'gitlab#7', false),
      account('occred:v1:gitlab:new:r1', 'gitlab#7', true),
      account('occred:v1:gitlab:other:r1', 'gitlab#9', false),
    ], () => 'Personal access token');

    expect(options.map((option) => option.reference.accountId))
      .toEqual(['occred:v1:gitlab:new:r1', 'occred:v1:gitlab:other:r1']);
  });

  test('names the person and never the credential reference', () => {
    const [option] = buildManagedAccountOptions(identity, gitlab, [account('occred:v1:gitlab:new:r1', 'gitlab#7', true)], () => 'Personal access token');
    expect(option.label).toBe('GitLab @ada · https://gitlab.com · Personal access token');
    expect(option.label).not.toContain('occred');
  });

  test('never offers the glab login, which Git transport cannot use', () => {
    const glab = { ...account('https://gitlab.com#cli:7', 'gitlab#7', true), source: 'cli' } as const;
    expect(buildManagedAccountOptions(identity, gitlab, [glab], () => 'CLI')).toEqual([]);
  });
});

describe('buildManagedAccountOptions for GitHub', () => {
  const identity = { provider: 'github', instance: 'github.com' } as const;
  const user = { id: 'github-9', username: 'ada', provider: 'github', instance: 'github.com' } as const;
  const oauth = {
    id: 'occred:v1:github:oauth:r1', credentialId: 'occred:v1:github:oauth:r1', credentialRevision: 1,
    providerUserId: 'github.com#9', providerUserStatus: 'available', user, current: false, source: 'oauth', status: 'valid',
  } as const;
  const gh = (current: boolean) => ({
    ...oauth, id: 'github.com#cli:9', credentialId: 'github.com#cli:9', current, source: 'cli',
  } as const);
  const sourceLabel = (entry: { source: string }) => (entry.source === 'cli' ? 'CLI' : 'OAuth');

  test('offers the gh account beside the OAuth account of the same person while gh is in use', () => {
    const options = buildManagedAccountOptions(identity, github, [oauth, gh(true)], sourceLabel);
    expect(options.map((option) => option.label)).toEqual([
      'GitHub @ada · github.com · OAuth',
      'GitHub @ada · github.com · CLI',
    ]);
    expect(options[1].reference).toEqual({ ...identity, accountId: 'github.com#cli:9' });
  });

  test('leaves the gh account out while another GitHub account is in use', () => {
    const options = buildManagedAccountOptions(identity, github, [{ ...oauth, current: true }, gh(false)], sourceLabel);
    expect(options.map((option) => option.reference.accountId)).toEqual([oauth.id]);
  });

  test('offers every gh login the host lists as usable, not only the one in use', () => {
    // A host gh is signed in to twice: the switch is on, and both logins are
    // usable, while `current` names the one an unbound use falls back to.
    const work = { ...gh(false), id: 'github.com#cli:10', credentialId: 'github.com#cli:10', providerUserId: 'github.com#10', usable: true };
    const options = buildManagedAccountOptions(identity, github, [{ ...oauth, current: true }, { ...gh(true), usable: true }, work], sourceLabel);
    expect(options.map((option) => option.reference.accountId)).toEqual([
      oauth.id,
      'github.com#cli:9',
      'github.com#cli:10',
    ]);
  });
});

describe('accountUsableByIdentity', () => {
  test('a CLI account counts only while it is the active account of a provider that uses it for transport', () => {
    expect(accountUsableByIdentity({ source: 'cli', current: true }, true)).toBe(true);
    expect(accountUsableByIdentity({ source: 'cli', current: false }, true)).toBe(false);
    expect(accountUsableByIdentity({ source: 'oauth', current: false }, true)).toBe(true);
    expect(accountUsableByIdentity({ source: 'cli', current: true }, false)).toBe(false);
  });

  test('a server that says which accounts are usable is believed over `current`', () => {
    // A gh host with several logins: each usable one can answer, though only
    // one of them is `current`. A server that says nothing keeps the old rule,
    // which the case above covers.
    expect(accountUsableByIdentity({ source: 'cli', current: false, usable: true }, true)).toBe(true);
    expect(accountUsableByIdentity({ source: 'cli', current: true, usable: false }, true)).toBe(false);
    // A provider that does not use its CLI for transport never does.
    expect(accountUsableByIdentity({ source: 'cli', current: false, usable: true }, false)).toBe(false);
  });

});

describe('unavailableAccountReason', () => {
  const ghBound = { provider: 'github', instance: 'github.com', accountId: 'github.com#cli:9' } as const;

  test('a gh-bound identity points to switching only while no gh account is in use', () => {
    expect(unavailableAccountReason(ghBound, [{ source: 'oauth', current: true }, { source: 'cli', current: false }], true)).toBe('cli-not-in-use');
    // Disabled or signed out: gh is not listed at all.
    expect(unavailableAccountReason(ghBound, [{ source: 'oauth', current: true }], true)).toBe('cli-not-in-use');
    // gh is in use, as another person: switching in Integrations cannot help.
    expect(unavailableAccountReason(ghBound, [{ source: 'cli', current: true }], true)).toBe('gone');
    // A host with several usable logins where the bound one is not among them:
    // the switch is on, so switching in Integrations still cannot help.
    expect(unavailableAccountReason(ghBound, [{ source: 'cli', current: false, usable: true }], true)).toBe('gone');
  });

  test('any other account is gone', () => {
    expect(unavailableAccountReason({ ...ghBound, accountId: 'occred:v1:github:oauth:r1' }, [], true)).toBe('gone');
    // A CLI login of a provider that does not use it for transport cannot be switched to.
    expect(unavailableAccountReason({ ...ghBound, provider: 'gitlab' }, [], false)).toBe('gone');
  });
});

describe('activeIdentityFor', () => {
  const fromAuthor = (author: { userName: string; userEmail: string }) =>
    ({ id: 'local-config', name: author.userName, ...author });
  const work = { id: 'work', name: 'Work', userName: 'Ada', userEmail: 'ada@work.example' };
  const system = { id: 'global', name: 'Machine', userName: 'Machine', userEmail: 'machine@example.invalid' };

  test('a repository with no author of its own is on the system identity', () => {
    // Both surfaces have to answer this the same way: the mobile Changes view
    // used to read "no identity" where the panel read "system identity".
    expect(activeIdentityFor([work], system, null, fromAuthor)).toBe(system);
    expect(activeIdentityFor([work], system, { userName: '', userEmail: '' }, fromAuthor)).toBe(system);
    expect(activeIdentityFor([work], null, null, fromAuthor)).toBeNull();
  });

  test('the repository author picks the identity, and is shown as itself when none matches', () => {
    expect(activeIdentityFor([work], system, { userName: 'Ada', userEmail: 'ada@work.example' }, fromAuthor)).toBe(work);
    expect(activeIdentityFor([work], system, system, fromAuthor)).toBe(system);
    expect(activeIdentityFor([work], system, { userName: 'Someone', userEmail: 'else@example.invalid' }, fromAuthor))
      .toEqual({ id: 'local-config', name: 'Someone', userName: 'Someone', userEmail: 'else@example.invalid' });
  });
});

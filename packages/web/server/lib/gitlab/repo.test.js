import { describe, expect, it, vi } from 'vitest';
import { parseGitLabRemoteUrl, rankGitLabRemotes, resolveGitLabProjectsFromDirectory } from './repo.js';

describe('GitLab repository resolution', () => {
  it('parses nested namespaces for supported remote forms', () => {
    const instance = 'https://gitlab.example.com';
    expect(parseGitLabRemoteUrl('git@gitlab.example.com:group/team/repo.git', instance)).toEqual({
      projectPath: 'group/team/repo', url: 'https://gitlab.example.com/group/team/repo',
    });
    expect(parseGitLabRemoteUrl('ssh://git@gitlab.example.com/group/team/repo.git', instance)?.projectPath).toBe('group/team/repo');
    expect(parseGitLabRemoteUrl('ssh://git@gitlab.example.com:2224/group/team/repo.git', instance)?.projectPath).toBe('group/team/repo');
    expect(parseGitLabRemoteUrl('https://gitlab.example.com/group/team/repo.git', instance)?.projectPath).toBe('group/team/repo');
  });

  it('rejects another host, credentials, and malformed paths', () => {
    const instance = 'https://gitlab.example.com';
    expect(parseGitLabRemoteUrl('git@other.example.com:group/repo.git', instance)).toBeNull();
    expect(parseGitLabRemoteUrl('https://token@gitlab.example.com/group/repo.git', instance)).toBeNull();
    expect(parseGitLabRemoteUrl('https://gitlab.example.com/repo.git', instance)).toBeNull();
  });

  it('rejects non-primitive remote URLs without normalizing the instance', () => {
    for (const value of [undefined, null, 42, {}, Object('https://gitlab.com/team/repo.git')]) {
      expect(parseGitLabRemoteUrl(value, '')).toBeNull();
    }
  });

  it('accepts HTTP remotes only for an HTTP loopback instance', () => {
    expect(parseGitLabRemoteUrl('http://localhost:8929/group/repo.git', 'http://localhost:8929')).toEqual({
      projectPath: 'group/repo', url: 'http://localhost:8929/group/repo',
    });
    expect(parseGitLabRemoteUrl('http://token@localhost:8929/group/repo.git', 'http://localhost:8929')).toBeNull();
    expect(parseGitLabRemoteUrl('http://gitlab.example.com/group/repo.git', 'https://gitlab.example.com')).toBeNull();
  });

  it('ranks explicit and tracking remotes ahead of conventional names', () => {
    const remotes = [{ name: 'origin' }, { name: 'fork' }, { name: 'upstream' }, { name: 'mirror' }];
    expect(rankGitLabRemotes(remotes, 'mirror', 'fork/topic')).toEqual(['mirror', 'fork', 'origin', 'upstream']);
  });

  it('ignores non-string names and tracking while accepting Object member names', () => {
    expect(rankGitLabRemotes([{ name: 42 }, null, { name: 'constructor' }], Object('fork'), 42))
      .toEqual(['origin', 'upstream', 'constructor']);
  });

  it('keeps an explicitly undefined remote name in exact-remote results', async () => {
    const result = await resolveGitLabProjectsFromDirectory('/repo', 'gitlab.com', undefined, {
      exactRemote: true,
      getRemotes: async () => [{ fetchUrl: 'https://gitlab.com/team/repo.git', pushUrl: '' }],
    });
    expect(result).toEqual({
      branch: '',
      tracking: '',
      projects: [{ projectPath: 'team/repo', url: 'https://gitlab.com/team/repo', remoteName: undefined }],
    });
    expect(result.projects[0]).toHaveProperty('remoteName');
  });

  it('reads a remote on an SSH alias that reaches the instance, and no other alias', async () => {
    const sshHostReaches = vi.fn(async (host, hostname, user) => host === 'gl-work' && hostname === 'gitlab.example.com' && user === 'git');
    const remotes = [
      { name: 'origin', fetchUrl: 'git@gl-work:team/repo.git', pushUrl: 'git@gl-work:team/repo.git' },
      { name: 'other', fetchUrl: 'git@gl-other:team/other.git', pushUrl: 'git@gl-other:team/other.git' },
    ];
    const result = await resolveGitLabProjectsFromDirectory('/repo', 'https://gitlab.example.com', undefined, {
      getStatus: async () => ({ current: 'main', tracking: '' }), getRemotes: async () => remotes, sshHostReaches,
    });
    expect(result.projects).toEqual([{ projectPath: 'team/repo', url: 'https://gitlab.example.com/team/repo', remoteName: 'origin' }]);
    const exact = await resolveGitLabProjectsFromDirectory('/repo', 'https://gitlab.example.com', 'origin', {
      exactRemote: true, getRemotes: async () => remotes, sshHostReaches,
    });
    expect(exact.projects).toEqual([{ projectPath: 'team/repo', url: 'https://gitlab.example.com/team/repo', remoteName: 'origin' }]);
  });

  it('reads a remote on the instance separate SSH address, and only that host and port', async () => {
    const instance = 'https://gitlab.example.com';
    // A `git@host:group/repo.git` remote names no port, so it reaches the address on 22.
    expect(parseGitLabRemoteUrl('git@ssh.gitlab.example.com:group/team/repo.git', instance, null, 'ssh://ssh.gitlab.example.com'))
      .toEqual({ projectPath: 'group/team/repo', url: 'https://gitlab.example.com/group/team/repo' });
    // An address on another port names another service.
    expect(parseGitLabRemoteUrl('git@ssh.gitlab.example.com:group/team/repo.git', instance, null, 'ssh://ssh.gitlab.example.com:2222'))
      .toBeNull();
    expect(parseGitLabRemoteUrl('ssh://git@ssh.gitlab.example.com:2222/group/team/repo.git', instance, null, 'ssh://ssh.gitlab.example.com:2222'))
      .toEqual({ projectPath: 'group/team/repo', url: 'https://gitlab.example.com/group/team/repo' });
    expect(parseGitLabRemoteUrl('ssh://git@ssh.gitlab.example.com/group/team/repo.git', instance, null, 'ssh://ssh.gitlab.example.com:2222'))
      .toBeNull();
    // Without an address the same remote belongs to no instance.
    expect(parseGitLabRemoteUrl('git@ssh.gitlab.example.com:group/team/repo.git', instance)).toBeNull();
    // And an address never claims a web remote.
    expect(parseGitLabRemoteUrl('https://ssh.gitlab.example.com/group/team/repo.git', instance, null, 'ssh://ssh.gitlab.example.com'))
      .toBeNull();
  });

  it('resolves a directory clone from the instance separate SSH address', async () => {
    const remotes = [{ name: 'origin', fetchUrl: 'git@ssh.gitlab.example.com:team/repo.git', pushUrl: 'git@ssh.gitlab.example.com:team/repo.git' }];
    const options = { getStatus: async () => ({ current: 'main', tracking: 'origin/main' }), getRemotes: async () => remotes };
    const resolved = await resolveGitLabProjectsFromDirectory('/repo', 'https://gitlab.example.com', undefined, {
      ...options, sshUrl: 'ssh://ssh.gitlab.example.com',
    });
    expect(resolved.projects).toEqual([{ projectPath: 'team/repo', url: 'https://gitlab.example.com/team/repo', remoteName: 'origin' }]);
    const withoutAddress = await resolveGitLabProjectsFromDirectory('/repo', 'https://gitlab.example.com', undefined, options);
    expect(withoutAddress.projects).toEqual([]);
  });

  it('deduplicates projects while preserving the highest-ranked remote', async () => {
    const result = await resolveGitLabProjectsFromDirectory('/repo', 'gitlab.example.com', 'fork', {
      getStatus: async () => ({ current: 'topic', tracking: 'origin/topic' }),
      getRemotes: async () => [
        { name: 'origin', fetchUrl: 'git@gitlab.example.com:team/repo.git', pushUrl: 'git@gitlab.example.com:team/repo.git' },
        { name: 'fork', fetchUrl: 'git@gitlab.example.com:me/repo.git', pushUrl: 'git@gitlab.example.com:me/repo.git' },
        { name: 'mirror', fetchUrl: 'https://gitlab.example.com/team/repo.git', pushUrl: '' },
      ],
    });
    expect(result).toEqual({
      branch: 'topic', tracking: 'origin/topic', projects: [
        { projectPath: 'me/repo', url: 'https://gitlab.example.com/me/repo', remoteName: 'fork' },
        { projectPath: 'team/repo', url: 'https://gitlab.example.com/team/repo', remoteName: 'origin' },
      ],
    });
  });
});

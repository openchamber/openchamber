import { describe, expect, it } from 'vitest';

import { normalizeRepositoryUrl, repositoryIdentityOfRemotes } from './repository-identity.js';

describe('repository identity', () => {
  it('gives one identity for the ssh and https forms of the same repository', () => {
    expect(normalizeRepositoryUrl('git@github.com:Org/Repo.git')).toBe('github.com/org/repo');
    expect(normalizeRepositoryUrl('https://github.com/org/repo')).toBe('github.com/org/repo');
    expect(normalizeRepositoryUrl('https://user:token@GitHub.com/Org/Repo.git/')).toBe('github.com/org/repo');
    expect(normalizeRepositoryUrl('ssh://git@github.com:22/org/repo.git')).toBe('github.com/org/repo');
  });

  it('keeps the case of the path on hosts that may treat it as meaningful, and a port that is not the default', () => {
    expect(normalizeRepositoryUrl('https://git.example.com/Team/Repo.git')).toBe('git.example.com/Team/Repo');
    expect(normalizeRepositoryUrl('ssh://git@git.example.com:2222/team/repo.git')).toBe('git.example.com:2222/team/repo');
    expect(normalizeRepositoryUrl('https://git.example.com:443/team/repo')).toBe('git.example.com/team/repo');
  });

  it('has no identity for a local path, and reads origin or the only remote', () => {
    expect(normalizeRepositoryUrl('/srv/git/repo.git')).toBeNull();
    expect(normalizeRepositoryUrl('C:/repos/repo')).toBeNull();
    expect(normalizeRepositoryUrl('file:///srv/repo.git')).toBeNull();
    expect(normalizeRepositoryUrl('https://github.com/org/%E0%A4%A.git')).toBeNull();
    expect(repositoryIdentityOfRemotes([{ name: 'upstream', fetchUrl: 'git@github.com:a/b.git' }])).toBe('github.com/a/b');
    expect(repositoryIdentityOfRemotes([{ name: 'upstream', fetchUrl: 'git@github.com:a/b.git' }, { name: 'origin', fetchUrl: 'git@github.com:me/b.git' }])).toBe('github.com/me/b');
    expect(repositoryIdentityOfRemotes([{ name: 'a', fetchUrl: 'git@github.com:a/b.git' }, { name: 'b', fetchUrl: 'git@github.com:c/d.git' }])).toBeNull();
    expect(repositoryIdentityOfRemotes([])).toBeNull();
  });
});

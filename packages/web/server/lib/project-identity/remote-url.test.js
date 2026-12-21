import { describe, expect, it } from 'vitest';
import { normalizeRemoteUrl } from './remote-url.js';
import { gitIdentityIdOf, identityRemoteNameOf } from './identity.js';

describe('normalizeRemoteUrl', () => {
  it('gives every transport spelling of one GitHub repository the same key', () => {
    const spellings = [
      'https://github.com/OpenChamber/OpenChamber.git',
      'https://user:secret-token@github.com/openchamber/openchamber/',
      'git@github.com:openchamber/openchamber.git',
      'ssh://git@github.com/openchamber/openchamber',
      'ssh://git@ssh.github.com:443/openchamber/openchamber.git',
      'git://github.com/openchamber/openchamber.git',
      'git+ssh://git@github.com/openchamber/openchamber.git',
    ];
    for (const spelling of spellings) expect(normalizeRemoteUrl(spelling)).toBe('github.com/openchamber/openchamber');
  });

  it('never keeps a credential or port in the key', () => {
    expect(normalizeRemoteUrl('https://oauth2:glpat-xyz@gitlab.example.com:8443/group/sub/repo.git')).toBe('gitlab.example.com/group/sub/repo');
    expect(normalizeRemoteUrl('ssh://git@git.example.com:2222/Team/Repo.git')).toBe('git.example.com/Team/Repo');
  });

  it('keeps path case on hosts that may be case-sensitive and folds it on known forges', () => {
    expect(normalizeRemoteUrl('git@git.example.com:Team/Repo.git')).toBe('git.example.com/Team/Repo');
    expect(normalizeRemoteUrl('git@GitLab.com:Group/Repo.git')).toBe('gitlab.com/group/repo');
  });

  it('gives the https and ssh spellings of an Azure DevOps repository the same key', () => {
    const key = 'dev.azure.com/org/project/_git/repo';
    expect(normalizeRemoteUrl('https://org@dev.azure.com/org/project/_git/repo')).toBe(key);
    expect(normalizeRemoteUrl('git@ssh.dev.azure.com:v3/org/project/repo')).toBe(key);
    expect(normalizeRemoteUrl('https://org.visualstudio.com/project/_git/repo')).toBe(key);
    expect(normalizeRemoteUrl('org@vs-ssh.visualstudio.com:v3/org/project/repo')).toBe(key);
  });

  it('uses the host an SSH alias resolves to', () => {
    expect(normalizeRemoteUrl('git@github-work:openchamber/openchamber.git', { hostName: 'github.com' })).toBe('github.com/openchamber/openchamber');
  });

  it('has no key for a remote that is a folder on this machine', () => {
    for (const local of ['/srv/git/repo.git', './sibling', '../repo', '~/repo.git', 'file:///srv/git/repo.git', 'C:\\repos\\app', '']) {
      expect(normalizeRemoteUrl(local)).toBeNull();
    }
  });
});

describe('project identity id', () => {
  it('is stable, hashed, and separates folders of one repository', () => {
    const root = gitIdentityIdOf('github.com/openchamber/openchamber', '');
    expect(root).toMatch(/^git_[0-9a-f]{32}$/);
    expect(gitIdentityIdOf('github.com/openchamber/openchamber', '')).toBe(root);
    expect(root).not.toContain('openchamber');
    expect(gitIdentityIdOf('github.com/openchamber/openchamber', 'packages/ui')).not.toBe(root);
  });

  it('follows origin, then upstream, then the only or first remote', () => {
    expect(identityRemoteNameOf(['upstream', 'origin'])).toBe('origin');
    expect(identityRemoteNameOf(['upstream', 'fork'])).toBe('upstream');
    expect(identityRemoteNameOf(['zeta', 'alpha'])).toBe('alpha');
    expect(identityRemoteNameOf([])).toBeNull();
  });
});

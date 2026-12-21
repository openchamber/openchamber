import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSourceControlAuthStore } from '../source-control/auth-storage.js';
import { createProvider } from './provider.js';
import { resolveGitLabProjectsFromDirectory } from './repo.js';

const ORIGIN = 'https://gitlab.example.com';
const SSH_REMOTE = 'git@ssh.gitlab.example.com:group/app.git';

const directories = [];
afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

async function setup(options = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-gitlab-'));
  directories.push(directory);
  const authStore = createSourceControlAuthStore({ filePath: path.join(directory, 'source-control-auth.json') });
  const resolved = [];
  // The remote list is the edge here: the real resolver reads a repository
  // cloned over the separate SSH host, whose SSH configuration names no alias.
  const resolveProjects = async (directoryPath, origin, remote, options) => {
    const result = await resolveGitLabProjectsFromDirectory(directoryPath, origin, remote, {
      ...options,
      getRemotes: async () => [{ name: 'origin', fetchUrl: SSH_REMOTE, pushUrl: SSH_REMOTE }],
      getStatus: async () => ({ current: 'feature', tracking: '' }),
      sshHostReaches: async () => false,
    });
    resolved.push(result.projects);
    throw new Error('stop after resolution');
  };
  const impl = createProvider({
    authStore,
    events: { connected: vi.fn(), invalidated: vi.fn(), removed: vi.fn() },
    resolveProjects,
    ...options,
  });
  return { impl, store: authStore.section('gitlab'), resolved };
}

describe('GitLab status without an account', () => {
  const execFile = vi.fn(async () => { throw Object.assign(new Error('spawn glab ENOENT'), { code: 'ENOENT' }); });

  it('confirms gitlab.com without creating a device code', async () => {
    const fetch = vi.fn(async (url) => (url === 'https://gitlab.com/api/v4/version'
      ? Response.json({ message: '401 Unauthorized' }, { status: 401, headers: { 'X-GitLab-Meta': '{"version":"1"}' } })
      : Response.json({ device_code: 'device', user_code: 'CODE', verification_uri: 'https://gitlab.com/oauth/device', expires_in: 300, interval: 5 })));
    const { impl } = await setup({ fetch, execFile });

    await expect(impl.auth.status({ instance: 'https://gitlab.com' })).resolves.toMatchObject({ status: 'disconnected', connected: false });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(['https://gitlab.com/api/v4/version']);
  });

  it('reports a host that does not answer as GitLab as unsupported', async () => {
    const fetch = vi.fn(async () => Response.json({ application: 'other' }));
    const { impl } = await setup({ fetch, execFile });

    await expect(impl.auth.status({ instance: 'https://example.com' })).resolves.toMatchObject({ status: 'unsupported', connected: false });
  });
});

describe('GitLab instance SSH address', () => {
  it('stores the instance\'s separate SSH address and claims SSH endpoints there', async () => {
    const { impl, store } = await setup();

    await expect(impl.auth.setSshUrl({ instance: ORIGIN, sshUrl: 'ssh://git@ssh.gitlab.example.com:2222' }))
      .resolves.toEqual({ sshUrl: 'ssh://ssh.gitlab.example.com:2222' });
    expect(await store.readInstance(ORIGIN)).toMatchObject({ sshUrl: 'ssh://ssh.gitlab.example.com:2222' });
    await expect(impl.auth.readSshUrl({ instance: ORIGIN })).resolves.toBe('ssh://ssh.gitlab.example.com:2222');
    await expect(impl.auth.listSshHosts()).resolves.toEqual([{ instance: ORIGIN, sshUrl: 'ssh://ssh.gitlab.example.com:2222' }]);
    const knownSshHosts = [{ instance: ORIGIN, sshUrl: 'ssh://ssh.gitlab.example.com:2222' }];
    expect(impl.auth.ownsHost({ host: 'ssh.gitlab.example.com', sshPort: 2222, knownInstances: [ORIGIN], knownSshHosts })).toBe(ORIGIN);
    expect(impl.auth.ownsHost({ host: 'ssh.gitlab.example.com', sshPort: 2200, knownInstances: [ORIGIN], knownSshHosts })).toBeNull();
    expect(impl.auth.ownsHost({ host: 'ssh.gitlab.example.com', port: 2222, knownInstances: [ORIGIN], knownSshHosts })).toBeNull();

    await expect(impl.auth.setSshUrl({ instance: ORIGIN, sshUrl: 'https://ssh.gitlab.example.com' }))
      .rejects.toMatchObject({ sourceControlResponse: { status: 400, body: { code: 'INVALID_SSH_URL' } } });
    await expect(impl.auth.setSshUrl({ instance: ORIGIN, sshUrl: null })).resolves.toEqual({ sshUrl: null });
    await expect(impl.auth.listSshHosts()).resolves.toEqual([]);
  });

  it('reads the project behind a remote on the separate SSH host once the address is set', async () => {
    const { impl, store, resolved } = await setup();
    await store.setAccount(ORIGIN, { token: 'pat-1', user: { id: 1, login: 'lab', name: 'Lab' }, source: 'pat' });
    const list = async () => {
      const session = await impl.auth.resolveAccount({ instance: ORIGIN });
      await expect(impl.resources.listChangeRequests({ session, directory: '/repo', remote: 'origin' })).rejects.toThrow('stop after resolution');
    };

    await list();
    await impl.auth.setSshUrl({ instance: ORIGIN, sshUrl: 'ssh://git@ssh.gitlab.example.com' });
    await list();

    expect(resolved).toEqual([
      [],
      [{ projectPath: 'group/app', url: `${ORIGIN}/group/app`, remoteName: 'origin' }],
    ]);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { createGitLabInstanceSshAddressAuth, gitLabResourceOptions, withInstanceSshUrl } from './instance-ssh-address.js';

const origin = 'https://gitlab.example.com';
const sshUrl = 'ssh://ssh.gitlab.example.com:2222';

const makeStore = (value = null) => {
  let stored = value;
  return {
    readInstance: vi.fn(async () => (stored ? { sshUrl: stored } : {})),
    setSshUrl: vi.fn(async (_instance, next) => { stored = next; return stored; }),
    listSshUrls: vi.fn(async () => (stored ? { [origin]: stored } : {})),
  };
};

describe('GitLab instance SSH address', () => {
  it('stores a normalized address and exposes it to instance and host matching', async () => {
    const store = makeStore();
    const auth = createGitLabInstanceSshAddressAuth(store);

    await expect(auth.setSshUrl({ instance: origin, sshUrl: 'ssh://git@ssh.gitlab.example.com:2222' }))
      .resolves.toEqual({ sshUrl });
    expect(store.setSshUrl).toHaveBeenCalledWith(origin, sshUrl);
    await expect(auth.readSshUrl({ instance: origin })).resolves.toBe(sshUrl);
    await expect(auth.listSshHosts()).resolves.toEqual([{ instance: origin, sshUrl }]);

    const knownSshHosts = [{ instance: origin, sshUrl }];
    expect(auth.ownsHost({ host: 'ssh.gitlab.example.com', sshPort: 2222, knownInstances: [], knownSshHosts })).toBe(origin);
    expect(auth.ownsHost({ host: 'ssh.gitlab.example.com', sshPort: 22, knownInstances: [], knownSshHosts })).toBeNull();
    expect(auth.ownsHost({ host: 'gitlab.example.com', knownInstances: [origin], knownSshHosts })).toBe(origin);
  });

  it('refuses an address that is not an SSH address', async () => {
    const store = makeStore();
    const auth = createGitLabInstanceSshAddressAuth(store);

    await expect(auth.setSshUrl({ instance: origin, sshUrl: 'https://ssh.gitlab.example.com' }))
      .rejects.toMatchObject({
        message: 'GitLab SSH URL must be an SSH address, such as ssh://git@example.com:2222',
        sourceControlResponse: { status: 400, body: { code: 'INVALID_SSH_URL' } },
      });
    expect(store.setSshUrl).not.toHaveBeenCalled();
  });

  it('clears the address', async () => {
    const store = makeStore(sshUrl);
    const auth = createGitLabInstanceSshAddressAuth(store);

    await expect(auth.setSshUrl({ instance: origin, sshUrl: null })).resolves.toEqual({ sshUrl: null });
    expect(store.setSshUrl).toHaveBeenCalledWith(origin, null);
    await expect(auth.listSshHosts()).resolves.toEqual([]);
  });

  it('gives the session resource service the address its instance stores', async () => {
    const resolveProjects = vi.fn(async () => ({ branch: '', tracking: '', projects: [] }));
    const options = { origin, client: {}, resolveProjects };
    const session = { instance: origin };

    withInstanceSshUrl(session, sshUrl);
    const withAddress = gitLabResourceOptions(options, session);
    await withAddress.resolveProjects?.('/repo', origin, 'origin');

    expect(resolveProjects).toHaveBeenCalledWith('/repo', origin, 'origin', { sshUrl });
    expect(options.resolveProjects).toBe(resolveProjects);

    const withoutAddress = gitLabResourceOptions(options, { instance: origin });
    await withoutAddress.resolveProjects?.('/repo', origin, 'origin', { exactRemote: true });

    expect(resolveProjects).toHaveBeenLastCalledWith('/repo', origin, 'origin', { exactRemote: true, sshUrl: null });
  });
});

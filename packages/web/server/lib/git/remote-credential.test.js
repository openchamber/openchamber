import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, expect, it, vi } from 'vitest';

import { createRemoteCredentials } from './remote-credential.js';
import { runGitCommand } from './service.js';

const directories = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(directories.splice(0).map((directory) => fs.rm(directory, { force: true, recursive: true })));
});

const ACCOUNT = { provider: 'github', instance: 'github.com', accountId: 'credential-1' };
const REMOTE = 'https://github.com/fixtures/repo.git';

async function repositoryWithIdentity(config) {
  const folder = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-remote-credential-')));
  directories.push(folder);
  const repository = path.join(folder, 'repo');
  const dataDir = path.join(folder, 'data');
  await fs.mkdir(dataDir);
  await fs.writeFile(path.join(dataDir, 'git-identities.json'), JSON.stringify({ profiles: [
    { id: 'work', name: 'Work', userName: 'Work', userEmail: 'work@example.invalid', account: ACCOUNT, transport: 'account' },
    { id: 'deploy', name: 'Deploy', userName: 'Deploy', userEmail: 'deploy@example.invalid', account: null, transport: 'ssh', sshCredentialId: 'key-1' },
  ] }), { mode: 0o600 });
  vi.stubEnv('OPENCHAMBER_DATA_DIR', dataDir);
  expect((await runGitCommand(folder, ['init', '-q', repository])).success).toBe(true);
  for (const [key, value] of config) expect((await runGitCommand(repository, ['config', key, value])).success).toBe(true);
  const resolve = vi.fn(async ({ endpoint }) => (endpoint.protocol === 'ssh'
    ? { mode: 'managed', transport: 'ssh', allowedEndpoint: endpoint, key: { privateKeyPath: path.join(folder, 'key'), cleanup: async () => true } }
    : { mode: 'managed', transport: 'https', username: 'x-access-token', password: 'token-secret', allowedEndpoint: endpoint }));
  const lease = createRemoteCredentials({
    accounts: { readAccount: async () => ({ credentialId: ACCOUNT.accountId, credentialRevision: 1, providerUserId: 'github.com#1' }), credentialResolver: { resolve } },
    readDefaultIdentityId: async () => 'deploy',
  });
  return { repository, resolve, lease };
}

it.each([REMOTE, 'https://github.com/fixtures/re=po.git'])('verifies TLS for the managed account even when the repository turns it off for %s', async (remote) => {
  const { repository, lease } = await repositoryWithIdentity([[`http.${remote}.sslVerify`, 'false'], ['http.sslVerify', 'false']]);
  const credential = await lease(remote, repository, process.env, 10_000);
  try {
    expect(credential?.secrets).toContain('token-secret');
    const effective = await runGitCommand(repository, [...credential.args, 'config', '--type=bool', '--get-urlmatch', 'http.sslVerify', remote], { env: credential.env });
    expect(effective.stderr).toBe('');
    expect(effective.stdout.trim()).toBe('true');
  } finally {
    await credential?.release();
  }
});

it('gives no managed credential to a repository that rewrites remote addresses', async () => {
  const { repository, resolve, lease } = await repositoryWithIdentity([['url.git@elsewhere.invalid:.insteadOf', 'git@example.invalid:']]);
  await expect(lease('git@example.invalid:fixtures/repo.git', repository, process.env, 10_000)).resolves.toBeNull();
  await expect(lease(REMOTE, repository, process.env, 10_000)).resolves.toBeNull();
  expect(resolve).not.toHaveBeenCalled();
});

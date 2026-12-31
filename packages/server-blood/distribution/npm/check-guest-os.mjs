import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [install, oracle] = process.argv.slice(2).map(path => resolve(path));
const root = await mkdtemp(join(os.tmpdir(), 'guest-os-'));
const [home, tmp] = [join(root, 'home'), join(root, 'tmp')];
const profiles = join(home, '.config/openchamber');
await Promise.all([mkdir(profiles, { recursive: true }), mkdir(tmp)]);
os.homedir = () => home;
os.tmpdir = () => tmp;
delete process.env.HOME;
const identity = { id: 'work', name: 'Work', userName: 'Fixture', userEmail: 'fixture@example.com', sshKey: '~/.ssh/work' };
await writeFile(join(profiles, 'git-identities.json'), JSON.stringify({ profiles: [identity] }));
delete process.env.OPENCHAMBER_DATA_DIR;

async function trace(server, id) {
  const load = file => import(pathToFileURL(join(server, 'lib', file)));
  const { expandHomePath } = await load('guests/sockets.js');
  const { readInstallFolders, readUploadFolders } = await load('guests/availability-routes.js');
  const { prepareGuestGitNetwork } = await load('guests/clone.js');
  const { checkGuestUpdate } = await load('guests/updates.js');
  const network = await prepareGuestGitNetwork('git@127.0.0.1:acme/app.git', { gitIdentityId: 'work' });
  const stale = join(tmp, 'openchamber-update-check-2147483646-abcdef');
  await mkdir(stale);
  await utimes(stale, 0, 0);
  const update = await checkGuestUpdate({ guest: { id: 'probe', version: '1.0.0', packageRoot: join(root, id, 'package') }, origin: { type: 'git', url: 'https://127.0.0.1/acme/app.git' }, persistPath: join(root, id), force: true, timeoutMs: 2000 });
  const removed = !existsSync(stale);
  await rm(stale, { recursive: true, force: true });
  return { socket: expandHomePath('~/run/a.sock'), folders: readInstallFolders(['~/work']), upload: readUploadFolders('["~/work"]'), ssh: network?.env?.GIT_SSH_COMMAND ?? null, update, removed };
}
try {
  const ours = await trace(join(install, 'node_modules/@openchamber/web/build/server'), 'ours');
  const theirs = await trace(oracle, 'theirs');
  assert.deepEqual(ours, theirs);
  assert.equal(ours.socket, join(home, 'run/a.sock'));
  assert.deepEqual(ours.folders, [join(home, 'work')]);
  assert.equal(ours.removed, true);
  console.log(`Replaced home and temporary folders are followed by sockets, folders, updates${ours.ssh?.includes(home) ? ' and SSH keys' : ''}`);
} finally { await rm(root, { recursive: true, force: true }); }

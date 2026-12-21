import fs from 'node:fs/promises';
import path from 'node:path';
import { guestDataDir } from '../../../guests/storage.js';
import { extensionFixture, fixtureGit } from '../extension.fixture.js';
import { check, eventually, startStand, type StandInstance } from '../stand.js';

type Guest = { id: string; path: string; enabled: boolean; capabilities?: { granted: string[] } };
const guests = async (instance: StandInstance) => (await instance.api<{ guests: Guest[] }>('/api/guests')).guests;
const installed = async (instance: StandInstance, id: string) => {
  const row = (await guests(instance)).find((guest) => guest.id === id);
  if (!row) throw new Error('Extension is missing');
  return row;
};
const grant = (instance: StandInstance, id: string) => instance.api(`/api/guests/${id}/capabilities`, {
  method: 'PUT', body: { granted: ['filesystem'] },
});
const put = (instance: StandInstance, id: string, enabled: boolean) => instance.api(`/api/guests/${id}/enabled`, {
  method: 'PUT', body: { enabled },
});
const install = (instance: StandInstance, file: string) => instance.api('/api/guests', { body: { path: file } });

const stand = await startStand();
try {
  const [a, b] = stand.instances;
  if (!a || !b) throw new Error('Expected two instances');
  const forward = async () => { await a.syncNow('extensions'); await b.syncNow('extensions'); };
  const zip = await extensionFixture(a.home, 'sync-playground');
  await install(a, zip.archive);
  await grant(a, 'sync-playground');
  await forward();
  check((await installed(b, 'sync-playground')).capabilities?.granted.includes('filesystem') === true,
    'ZIP and matching scoped grant arrive on B');

  const folder = await extensionFixture(a.home, 'local-playground');
  await install(a, folder.root);
  await forward();
  check(!(await guests(b)).some((guest) => guest.id === 'local-playground'), 'folder install stays on A');

  const different = await extensionFixture(a.home, 'different-playground');
  await install(a, different.archive);
  const copied = await installed(a, 'different-playground');
  await fs.writeFile(path.join(copied.path, 'index.html'), '<html>Different package</html>');
  await grant(a, 'different-playground');
  await forward();
  check((await installed(b, 'different-playground')).capabilities?.granted.length === 0,
    'different package digest leaves the extension asking for approval');

  await put(a, 'sync-playground', false);
  await forward();
  check(!(await installed(b, 'sync-playground')).enabled, 'disabling on A disables on B');
  await put(b, 'sync-playground', true);
  await b.syncNow('extensions');
  await a.syncNow('extensions');
  check((await installed(a, 'sync-playground')).enabled, 'enabling on B enables on A');

  const storeFile = path.join(a.dataDir, 'extensions.json');
  const store = JSON.parse(await fs.readFile(storeFile, 'utf8'));
  store.disabledGuests = { ...store.disabledGuests, 'sync-playground': true };
  await fs.writeFile(storeFile, JSON.stringify(store));
  await eventually(async () => !(await installed(b, 'sync-playground')).enabled, 'an editor change reaches B without sync now');
  await put(a, 'sync-playground', true);
  await forward();
  const kept = guestDataDir(path.join(b.dataDir, 'extensions.json'), 'sync-playground');
  await fs.mkdir(kept, { recursive: true });
  await fs.writeFile(path.join(kept, 'keep.txt'), 'local data on B');
  await a.api('/api/guests/sync-playground', { method: 'DELETE' });
  await forward();
  const pending = await b.api<{ pending: string[] }>('/api/guests/sync-removals');
  check(!(await installed(b, 'sync-playground')).enabled && pending.pending.includes('sync-playground'), 'remote removal disables and is pending on B');
  await b.restart();
  check(await fs.readFile(path.join(kept, 'keep.txt'), 'utf8') === 'local data on B', 'remote removal keeps extension data on B');
  check((await b.api<{ pending: string[] }>('/api/guests/sync-removals')).pending.includes('sync-playground'), 'removal stays pending after restart');

  const repo = await extensionFixture(a.home, 'git-playground');
  const url = 'https://example.test/extension.git';
  fixtureGit(repo.root, 'init', '-q', '-b', 'main');
  fixtureGit(repo.root, 'add', '.');
  fixtureGit(repo.root, 'commit', '-qm', 'Pinned extension package');
  const pinned = fixtureGit(repo.root, 'rev-parse', 'HEAD');
  for (const instance of [a, b]) {
    fixtureGit(repo.root, 'config', '--file', path.join(instance.home, '.gitconfig'), `url.file://${repo.root}.insteadOf`, url);
  }
  await a.api('/api/guests', { body: { url: `${url}#main` } });
  await grant(a, 'git-playground');
  await fs.writeFile(path.join(repo.root, 'index.html'), '<html>New commit</html>');
  fixtureGit(repo.root, 'commit', '-qam', 'Advance the branch');
  await forward();
  const git = await installed(b, 'git-playground');
  check(fixtureGit(git.path, 'rev-parse', 'HEAD') === pinned && git.capabilities?.granted.includes('filesystem') === true,
    'Git install checks out the pinned commit after its branch moves');
  await b.api('/api/guests/git-playground/update', { method: 'POST' });
  check((await installed(b, 'git-playground')).capabilities?.granted.length === 0,
    'Git update on B requires approval for the new package digest');

  const large = await extensionFixture(a.home, 'large-playground', { padding: 6_000_000 });
  await install(a, large.archive);
  await forward();
  const sync = await a.api<{ status: { namespaces: { extensions: { skipped: { reason: string }[] } } } }>('/api/openchamber-account/sync/status');
  check(sync.status.namespaces.extensions.skipped.some(({ reason }) => reason === 'too-large')
    && !(await guests(b)).some((guest) => guest.id === 'large-playground'), '6 MB ZIP stays local and is listed as too large');
} finally {
  await stand.stop();
}

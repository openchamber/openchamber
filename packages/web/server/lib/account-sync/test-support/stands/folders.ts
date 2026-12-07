import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createProjectIdFromPath } from '../../../projects/project-id.js';
import type { SessionFolder, StoredFolderSnapshot } from '../../../session-folders/contracts.js';
import type { StoredDraft } from '../../../session-drafts/routes.js';
import { check, eventually, startStand, type StandInstance } from '../stand.js';

const project = async (instance: StandInstance) => {
  const directory = path.join(instance.home, 'project');
  await fs.mkdir(directory);
  execFileSync('git', ['init', '-q', directory]);
  execFileSync('git', ['-C', directory, 'remote', 'add', 'origin', 'https://example.test/owner/project.git']);
  return { id: createProjectIdFromPath(directory), path: directory };
};
const add = (instance: StandInstance, entry: Awaited<ReturnType<typeof project>>) =>
  instance.api('/api/config/settings', { method: 'PUT', body: { projects: [entry], activeProjectId: entry.id } });
const getFolders = async (instance: StandInstance, directory: string) =>
  (await instance.api<StoredFolderSnapshot>('/api/session-folders')).foldersMap?.[directory] ?? [];
const create = (instance: StandInstance, directory: string, id: string, name: string, sessionId: string) =>
  instance.api('/api/session-folders', {
    method: 'PATCH',
    body: { changes: [
      { type: 'create', scopeKey: directory, folder: { id, name, createdAt: 12, parentId: null } },
      { type: 'assign', scopeKey: directory, folderId: id, sessionIds: [sessionId] },
    ] },
  });
const drafts = async (instance: StandInstance) => (await instance.api<{ drafts: StoredDraft[] }>('/api/session-drafts')).drafts;
const watchDraftChanges = async (instance: StandInstance) => {
  const response = await fetch(`${instance.url}/api/openchamber/events`, { signal: AbortSignal.timeout(40_000) });
  if (!response.ok || !response.body) throw new Error('The event stream is unavailable');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  return {
    async changed() {
      let text = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return false;
        text += decoder.decode(value, { stream: true });
        if (text.includes('"openchamber:session-drafts-changed"')) return true;
      }
    },
    close: () => reader.cancel().catch(() => {}),
  };
};
const upload = (id: string, data: Buffer) => ({
  id, filename: `${id}.bin`, mimeType: 'application/octet-stream', size: data.length,
  dataUrl: `data:application/octet-stream;base64,${data.toString('base64')}`,
});
const sourceFile = 'sessions-directories.json';
const draftFile = 'session-drafts.json';

const stand = await startStand();
try {
  const [a, b] = stand.instances;
  if (!a || !b) throw new Error('Two servers are required');
  const pa = await project(a);
  const pb = await project(b);
  await add(a, pa);
  await create(a, pa.path, 'original', 'Inbox', 'session-a');
  await a.syncNow('folders');
  await b.syncNow('folders');
  const blocked = await b.syncStatus();
  check(JSON.stringify(blocked.status).includes('project unavailable') && (await getFolders(b, pb.path)).length === 0, 'folders defer until the project exists locally');
  await add(b, pb);
  await eventually(async () => {
    const [folder] = await getFolders(b, pb.path);
    return folder?.id === 'original' && folder.sessionSources?.['session-a'] === a.deviceId;
  }, 'adding a checkout applies the folders and preserves the remote session device');

  const folderDisk = JSON.parse(await fs.readFile(path.join(a.dataDir, sourceFile), 'utf8'));
  folderDisk.foldersMap[pa.path][0].name = 'Edited on disk';
  await fs.writeFile(path.join(a.dataDir, sourceFile), JSON.stringify(folderDisk));
  await eventually(async () => (await getFolders(b, pb.path))[0]?.name === 'Edited on disk', 'folder file edits sync without a manual round');

  for (const instance of [a, b]) await instance.api('/api/openchamber-account/sync/kinds', { method: 'PUT', body: { folders: false } });
  await create(a, pa.path, 'twin-a', 'Same name', 'twin-session-a');
  await create(b, pb.path, 'twin-b', 'same name', 'twin-session-b');
  await b.api('/api/session-drafts/redirect-probe', {
    method: 'PUT', body: { directory: pb.path, projectId: pb.id, text: 'Saved before the merge', targetFolderId: 'twin-b' },
  });
  if ((await drafts(b))[0]?.targetFolderId !== 'twin-b') throw new Error('The draft must name the losing folder before the merge');
  const joined = (folders: SessionFolder[]) => {
    const twins = folders.filter((folder) => folder.name.toLowerCase() === 'same name');
    return twins.length === 1 && twins[0]?.id === 'twin-a' && twins[0].sessionIds.length === 2;
  };
  const draftChanges = await watchDraftChanges(b);
  try {
    for (const instance of [a, b]) await instance.api('/api/openchamber-account/sync/kinds', { method: 'PUT', body: { folders: true } });
    await eventually(async () => joined(await getFolders(a, pa.path)) && joined(await getFolders(b, pb.path)), 'independently created same-name folders converge with both session lists', 30_000);
    check(await draftChanges.changed() && (await drafts(b))[0]?.targetFolderId === 'twin-a', 'a folder merge refreshes drafts that named the old folder');
  } finally { await draftChanges.close(); }
  await b.api('/api/session-drafts/redirect-probe', { method: 'DELETE' });
  await b.syncNow('drafts');
  await a.syncNow('drafts');
  await b.api('/api/session-folders', { method: 'PATCH', body: { changes: [{ type: 'delete', scopeKey: pb.path, folderIds: ['original'] }] } });
  await b.syncNow('folders');
  await a.syncNow('folders');
  check((await getFolders(a, pa.path)).every(({ id }) => id !== 'original'), 'a folder deleted on B is removed on A');

  const bytes = randomBytes(25_000);
  const small = upload('small', bytes);
  const large = upload('large', Buffer.alloc(6_000_000));
  await a.api('/api/session-drafts/draft', {
    method: 'PUT', body: { directory: pa.path, projectId: pa.id, text: 'Start on A', attachments: [small, large], targetFolderId: 'twin-b' },
  });
  await a.syncNow('drafts');
  await b.syncNow('drafts');
  const [draft] = await drafts(b);
  check(draft?.text === 'Start on A' && draft.directory === pb.path && draft.projectId === pb.id, 'the draft opens against the matching checkout on B');
  check(draft?.targetFolderId === 'twin-a', 'a saved draft target follows the surviving folder');
  check(draft?.attachments.some((attachment) => attachment.kind === 'data' && attachment.pending) === true, 'the attachment remains pending until the draft opens');
  check(draft?.attachmentNotes?.some(({ reason, size }) => reason === 'too-large' && size === 6_000_000) === true
    && (await fs.stat(path.join(a.dataDir, 'session-drafts', 'draft', 'large'))).size === 6_000_000,
  'the 6 MB attachment stays on A and B receives its note');
  const attachment = await fetch(`${b.url}/api/session-drafts/draft/attachments/small`);
  check(attachment.ok && Buffer.from(await attachment.arrayBuffer()).equals(bytes), 'opening the draft serves the original small attachment on B');
  await b.api('/api/session-drafts/draft', {
    method: 'PUT', body: { directory: pb.path, projectId: pb.id, text: 'Ready to send on B', attachments: [{ ...small, dataUrl: undefined }] },
  });
  await b.syncNow('drafts');
  await a.syncNow('drafts');
  check((await drafts(a))[0]?.text === 'Ready to send on B', 'the draft edited on B is updated on A');

  const draftDisk = JSON.parse(await fs.readFile(path.join(b.dataDir, draftFile), 'utf8'));
  draftDisk.drafts[0].text = 'Draft edited on disk';
  await fs.writeFile(path.join(b.dataDir, draftFile), JSON.stringify(draftDisk));
  await eventually(async () => (await drafts(a))[0]?.text === 'Draft edited on disk', 'draft file edits sync without a manual round', 25_000);
  await b.api('/api/session-drafts/draft', { method: 'DELETE' });
  await b.syncNow('drafts');
  await a.syncNow('drafts');
  const retained = await fetch(`${a.url}/api/session-drafts/draft/attachments/small`);
  check((await drafts(b)).length === 0 && (await drafts(a))[0]?.attachments.some(({ id }) => id === 'large') === true
    && retained.ok && Buffer.from(await retained.arrayBuffer()).equals(bytes),
    'discarding the draft keeps all attachments on A when a local-only file is present');

  await a.api('/api/session-drafts/finish', { method: 'PUT', body: { directory: pa.path, projectId: pa.id, text: 'Finish on B', attachments: [small] } });
  await a.syncNow('drafts');
  await b.syncNow('drafts');
  const finish = await fetch(`${b.url}/api/session-drafts/finish/attachments/small`);
  check(finish.ok && Buffer.from(await finish.arrayBuffer()).equals(bytes), 'B can resume a draft with all its attachments');
  await b.api('/api/session-drafts/finish', { method: 'DELETE' });
  await b.syncNow('drafts');
  await a.syncNow('drafts');
  check((await drafts(a)).every(({ id }) => id !== 'finish'), 'finishing a draft on B removes it on A');

  await a.api('/api/session-drafts/pending-removal', {
    method: 'PUT', body: { directory: pa.path, projectId: pa.id, text: 'Attachment pending on B', attachments: [small] },
  });
  await a.syncNow('drafts');
  await b.syncNow('drafts');
  const pending = (await drafts(b)).find(({ id }) => id === 'pending-removal');
  if (!pending?.attachments.some((entry) => entry.kind === 'data' && entry.pending)) throw new Error('The removed attachment must still be pending on B');
  const deletedBefore = stand.server.rows('drafts').filter(({ deleted }) => deleted).length;
  await b.api('/api/session-drafts/pending-removal', {
    method: 'PUT', body: { directory: pb.path, projectId: pb.id, text: 'Removed without opening', attachments: [] },
  });
  await b.syncNow('drafts');
  await a.syncNow('drafts');
  await a.syncNow('drafts');
  const sourceUpload = await fetch(`${a.url}/api/session-drafts/pending-removal/attachments/small`);
  const sourceFileExists = await fs.stat(path.join(a.dataDir, 'session-drafts', 'pending-removal', 'small')).then(() => true, () => false);
  check(sourceUpload.status === 404 && !sourceFileExists && stand.server.rows('drafts').filter(({ deleted }) => deleted).length > deletedBefore,
    'removing an unopened attachment deletes its bytes and tombstones the account object');
} finally {
  await stand.stop();
}

const enterprise = await startStand({ instances: 1, extraEnv: { OPENCHAMBER_ENTERPRISE_MODE: '1' } });
try {
  const [instance] = enterprise.instances;
  if (!instance) throw new Error('An enterprise server is required');
  const entry = await project(instance);
  await add(instance, entry);
  await create(instance, entry.path, 'private', 'Private', 'private-session');
  await instance.api('/api/session-drafts/private', { method: 'PUT', body: { directory: entry.path, projectId: entry.id, text: 'Private draft' } });
  await instance.syncNow();
  const status = await instance.syncStatus();
  check(status.status?.namespaces.folders?.state === 'blocked-by-policy' && status.status?.namespaces.drafts?.state === 'blocked-by-policy'
    && enterprise.server.rows('drafts').length === 0 && enterprise.server.rows('folders').length === 0,
  'enterprise policy blocks both namespaces at the running server');
} finally {
  await enterprise.stop();
}

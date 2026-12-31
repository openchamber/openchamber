import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { logicalKey, logicalKeyComponents } from '@openchamber/account-core';
import { z } from 'zod';
import { snapshotSshPrivateKey } from '../../git/credential-resolver.js';
import { createSshPassphraseStore } from '../../git/ssh-passphrases.js';
import { openCodeCredentials } from '../../opencode/auth.js';
import { adapterOptions, checkedChange, recordItem, watchFiles } from './records.js';
import type { ManagedSshCredentialRecord as Record } from '../../../../contracts/lib/git/ssh-credential-storage.js';
import type { ApplyOp, ApplyResult } from '../../../../contracts/lib/account-sync/contracts.js';
import type { createSshKeysAdapter as Create } from '../../../../contracts/lib/account-sync/adapters/ssh-keys.js';

const scope = 'ssh-keys';
const fingerprintKey = z.tuple([z.string().regex(/^SHA256:[A-Za-z0-9+/]{43}=?$/)]);
const schema = z.strictObject({
  id: z.string().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/),
  privateKey: z.string().max(65536).regex(/^[A-Za-z0-9+/]+={0,2}$/),
  passphrase: z.string().max(1024).regex(/^[^\0\r\n]*$/).nullable(),
});
function phrases() {
  const source = openCodeCredentials();
  if (!source?.create || !source.remove) throw new Error('SSH passphrase storage is unavailable');
  return createSshPassphraseStore({ list: source.list, create: source.create, remove: source.remove });
}
export const createSshKeysAdapter: typeof Create = ({ home, dataDir, store }) => {
  const root = path.join(home, '.ssh');
  const snapshotRoot = path.join(dataDir, 'git-ssh-operation-keys');
  const inspect = (privateKeyPath: string, passphrase: string | null, incoming: boolean) => snapshotSshPrivateKey({
    privateKeyPath, snapshotRoot, operationId: `${incoming ? 'sync' : 'sync_read'}_${randomUUID()}`, deadline: Date.now() + 10000,
    requirePrivateMode: true, rejectSymlinkPath: true, passphrase: passphrase ?? '', approvedRoot: incoming ? root : undefined,
  });
  async function load(record: Record) {
    const ref = record.passphraseCredentialId;
    const passphrase = ref ? await phrases().read(ref) : null;
    if (ref && passphrase === null) throw new Error('SSH passphrase is unavailable for sync');
    const snapshot = await inspect(record.privateKeyPath, passphrase, false);
    let value;
    let removed;
    try {
      if (snapshot.fingerprint !== record.fingerprint) throw new Error('SSH fingerprint did not match');
      const privateKey = await fs.readFile(snapshot.privateKeyPath, 'base64');
      value = schema.parse({ id: record.id, privateKey, passphrase });
    } finally { removed = await snapshot.cleanup(); }
    if (!removed) throw new Error('SSH snapshot could not be removed');
    return value;
  }
  async function publish(value: z.infer<typeof schema>, fingerprint: string) {
    await fs.mkdir(root, { recursive: true, mode: 0o700 });
    if (!(await fs.lstat(root)).isDirectory()) throw new Error('SSH directory is unavailable');
    const file = path.join(root, `openchamber-${randomUUID()}`);
    const bytes = Buffer.from(value.privateKey, 'base64');
    if (bytes.toString('base64') !== value.privateKey) throw new Error('Invalid synced SSH key');
    const ref = value.passphrase === null ? null : `cred_${randomUUID().replaceAll('-', '')}`;
    const vault = ref && phrases();
    const handle = await fs.open(file, 'wx', 0o600);
    async function rollback() {
      await fs.rm(file, { force: true });
      if (ref && vault) await vault.remove(ref);
    }
    try {
      try { await handle.writeFile(bytes); await handle.sync(); }
      finally { await handle.close(); }
      const snapshot = await inspect(file, value.passphrase, true);
      if (!await snapshot.cleanup() || snapshot.fingerprint !== fingerprint) throw new Error('Synced SSH fingerprint could not be verified');
      const next: Record = { id: value.id, privateKeyPath: file, fingerprint };
      if (ref && vault && value.passphrase !== null) {
        await vault.create(ref, value.passphrase);
        next.passphraseCredentialId = ref;
      }
      return { next, rollback };
    } catch (error) { await rollback(); throw error; }
  }
  async function apply(op: ApplyOp): Promise<ApplyResult> {
    const parsed = fingerprintKey.safeParse(logicalKeyComponents(op.key));
    if (!parsed.success) return { key: op.key, result: 'rejected', reason: 'Invalid SSH fingerprint' };
    const [fingerprint] = parsed.data;
    return store.importCredential<ApplyResult>(fingerprint, async current => {
      const { result, next } = checkedChange(op, current && await load(current), schema);
      if (next === undefined) return { result };
      if (next === null) return { result, next };
      if (current && next.id !== current.id) {
        return { result: { key: op.key, result: 'deferred', reason: 'SSH key already has a local credential ID' } };
      }
      return { result, ...await publish(next, fingerprint) };
    });
  }
  return {
    ...adapterOptions(scope, true), scopeOf: () => scope,
    async list() {
      const items = [];
      let complete = true;
      for (const row of (await store.read()).keys) {
        try {
          const stat = await fs.lstat(row.privateKeyPath);
          if (!stat.isFile()) { complete = false; continue; }
          const fingerprint = [row.id, row.passphraseCredentialId ?? '', stat.ino, stat.mtimeMs, stat.ctimeMs, stat.size].join(':');
          items.push({ key: logicalKey(row.fingerprint), scope, fingerprint });
        } catch { complete = false; }
      }
      if (new Set(items.map(row => row.key)).size !== items.length) throw new Error('Multiple SSH credentials use the same fingerprint');
      return { scopes: [{ id: scope, complete }], items };
    },
    async read(key) {
      try {
        const row = (await store.read()).keys.find(entry => logicalKey(entry.fingerprint) === key);
        if (row) return recordItem(await load(row));
      } catch { throw new Error('SSH credential could not be read'); }
      throw new Error('SSH credential is no longer available');
    },
    apply: ops => Promise.all(ops.map(op => apply(op).catch((): ApplyResult =>
      ({ key: op.key, result: 'deferred', reason: 'SSH credential could not be imported' })))),
    watch: mark => watchFiles([path.join(dataDir, 'git-ssh-credentials.json')], mark),
  };
};

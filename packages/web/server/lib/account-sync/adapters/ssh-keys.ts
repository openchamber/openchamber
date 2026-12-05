import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { logicalKey, logicalKeyComponents } from '@openchamber/account-core';
import { z } from 'zod';

import { snapshotSshPrivateKey } from '../../git/credential-resolver.js';
import type { createManagedSshCredentialStore, ManagedSshCredentialRecord } from '../../git/ssh-credential-storage.js';
import { createSshPassphraseStore } from '../../git/ssh-passphrases.js';
import { openCodeCredentials } from '../../opencode/auth.js';
import type { ApplyOp, ApplyResult, SyncAdapter } from '../contracts.js';
import { adapterOptions, checkedChange, recordItem, watchFiles } from './records.js';

const fingerprintSchema = z.string().regex(/^SHA256:[A-Za-z0-9+/]{43}=?$/);
const keySchema = z.strictObject({
  id: z.string().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/),
  privateKey: z.string().max(64 * 1024).regex(/^[A-Za-z0-9+/]+={0,2}$/),
  passphrase: z.string().max(1024).regex(/^[^\0\r\n]*$/).nullable(),
});

const passphrases = () => {
  const current = openCodeCredentials();
  if (!current?.create || !current.remove) throw new Error('SSH passphrase storage is unavailable');
  return createSshPassphraseStore({ list: current.list, create: current.create, remove: current.remove });
};

const readKey = async (record: ManagedSshCredentialRecord, snapshotRoot: string) => {
  const passphrase = record.passphraseCredentialId ? await passphrases().read(record.passphraseCredentialId) : null;
  if (record.passphraseCredentialId && passphrase === null) throw new Error('SSH passphrase is unavailable for sync');
  const snapshot = await snapshotSshPrivateKey({
    privateKeyPath: record.privateKeyPath, snapshotRoot, operationId: `sync_read_${randomUUID()}`,
    deadline: Date.now() + 10_000, requirePrivateMode: true, rejectSymlinkPath: true, passphrase: passphrase ?? '',
  });
  let value: z.output<typeof keySchema>;
  let cleaned = false;
  try {
    if (snapshot.fingerprint !== record.fingerprint) throw new Error('SSH fingerprint did not match');
    value = keySchema.parse({ id: record.id, privateKey: await fs.readFile(snapshot.privateKeyPath, 'base64'), passphrase });
  } finally {
    cleaned = await snapshot.cleanup();
  }
  if (!cleaned) throw new Error('SSH snapshot could not be removed');
  return value;
};

export const createSshKeysAdapter = ({ home, dataDir, store }: {
  home: string; dataDir: string; store: ReturnType<typeof createManagedSshCredentialStore>;
}): SyncAdapter => {
  const root = path.join(home, '.ssh');
  const storeFile = path.join(dataDir, 'git-ssh-credentials.json');
  const snapshotRoot = path.join(dataDir, 'git-ssh-operation-keys');
  const apply = async (op: ApplyOp): Promise<ApplyResult> => {
    const parts = logicalKeyComponents(op.key);
    const fingerprint = fingerprintSchema.safeParse(parts[0]);
    if (!fingerprint.success || parts.length !== 1) return { key: op.key, result: 'rejected', reason: 'Invalid SSH fingerprint' };
    return store.importCredential<ApplyResult>(fingerprint.data, async (current) => {
      const { result, next } = checkedChange(op, current ? await readKey(current, snapshotRoot) : null, keySchema);
      if (next === undefined) return { result };
      if (!next) return { result, next: null };
      if (current && next.id !== current.id) return { result: { key: op.key, result: 'deferred', reason: 'SSH key already has a local credential ID' } };
      await fs.mkdir(root, { recursive: true, mode: 0o700 });
      if (!await fs.lstat(root).then((stat) => stat.isDirectory())) throw new Error('SSH directory is unavailable');
      const file = path.join(root, `openchamber-${randomUUID()}`);
      const bytes = Buffer.from(next.privateKey, 'base64');
      if (bytes.toString('base64') !== next.privateKey) throw new Error('Invalid synced SSH key');
      const phraseId = next.passphrase === null ? null : `cred_${randomUUID().replaceAll('-', '')}`;
      const phrases = phraseId ? passphrases() : null;
      const handle = await fs.open(file, 'wx', 0o600);
      const rollback = async () => {
        await fs.rm(file, { force: true });
        if (phraseId && phrases) await phrases.remove(phraseId);
      };
      try {
        try {
          await handle.writeFile(bytes);
          await handle.sync();
        } finally {
          await handle.close();
        }
        const snapshot = await snapshotSshPrivateKey({
          privateKeyPath: file, snapshotRoot,
          operationId: `sync_${randomUUID()}`, deadline: Date.now() + 10_000,
          approvedRoot: root, requirePrivateMode: true, rejectSymlinkPath: true, passphrase: next.passphrase ?? '',
        });
        if (!await snapshot.cleanup() || snapshot.fingerprint !== fingerprint.data) throw new Error('Synced SSH fingerprint could not be verified');
        if (phraseId && phrases && next.passphrase !== null) await phrases.create(phraseId, next.passphrase);
        const record: ManagedSshCredentialRecord = { id: next.id, privateKeyPath: file, fingerprint: fingerprint.data };
        if (phraseId) record.passphraseCredentialId = phraseId;
        return { result, next: record, rollback };
      } catch (error) {
        await rollback();
        throw error;
      }
    });
  };
  return {
    ...adapterOptions('ssh-keys', true),
    scopeOf: () => 'ssh-keys',
    async list() {
      const { keys } = await store.read();
      const scopes = [{ id: 'ssh-keys', complete: true }];
      const items = [];
      for (const record of keys) {
        try {
          const stat = await fs.lstat(record.privateKeyPath);
          if (!stat.isFile()) throw new Error('SSH key is unavailable');
          items.push({
            key: logicalKey(record.fingerprint), scope: 'ssh-keys',
            fingerprint: `${record.id}:${record.passphraseCredentialId ?? ''}:${stat.ino}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}`,
          });
        } catch {
          scopes[0] = { id: 'ssh-keys', complete: false };
        }
      }
      if (new Set(items.map(({ key }) => key)).size !== items.length) throw new Error('Multiple SSH credentials use the same fingerprint');
      return { scopes, items };
    },
    async read(key) {
      try {
        const record = (await store.read()).keys.find(({ fingerprint }) => logicalKey(fingerprint) === key);
        if (record) return recordItem(await readKey(record, snapshotRoot));
      } catch {
        throw new Error('SSH credential could not be read');
      }
      throw new Error('SSH credential is no longer available');
    },
    apply: (ops) => Promise.all(ops.map((op) => apply(op).catch((): ApplyResult =>
      ({ key: op.key, result: 'deferred', reason: 'SSH credential could not be imported' })))),
    watch: (markDirty) => watchFiles([storeFile], markDirty),
  };
};

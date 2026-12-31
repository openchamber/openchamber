import fs from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { privateGitFile } from '../../git-private-file.js';
import { publishFileChange } from '../shared/file-publication.js';
import { isString } from '../shared/guards.js';
import type { ManagedSshCredentialRecord } from '../../../contracts/lib/git/ssh-credential-storage.js';
export type { ManagedSshCredentialRecord } from '../../../contracts/lib/git/ssh-credential-storage.js';
type Factory = typeof import('../../../contracts/lib/git/ssh-credential-storage.js').createManagedSshCredentialStore;
const invalid = () => Object.assign(new Error('Managed SSH credential store is invalid'), { code: 'INVALID_MANAGED_SSH_CREDENTIAL_STORE' });
const id = z.string().min(1).refine(s => s.trim() === s && !s.includes('\0'));
const entry = z.strictObject({
  id, privateKeyPath: z.string().refine(s => isAbsolute(s) && !/[\0\r\n]/.test(s)),
  fingerprint: z.string().regex(/^SHA256:[A-Za-z0-9+/]{43}=?$/),
  passphraseCredentialId: z.string().regex(/^cred_[A-Za-z0-9_-]+$/).optional(),
}).refine(row => !Object.hasOwn(row, 'passphraseCredentialId') || !!row.passphraseCredentialId).readonly();
const document = z.strictObject({
  version: z.literal(1), keys: z.array(entry).refine(rows => new Set(rows.map(row => row.id)).size === rows.length).readonly(),
}).readonly();
export const createManagedSshCredentialStore: Factory = ({ filePath, fsImpl = fs, lockWaitMs = 2000 } = {}) => {
  if (!isString(filePath) || !isAbsolute(filePath) || !Number.isSafeInteger(lockWaitMs) || lockWaitMs < 0) {
    throw new TypeError('Managed SSH credential store path is invalid');
  }
  const path = filePath;
  const file = privateGitFile(path, fsImpl, lockWaitMs, invalid);
  const load = () => file.load(document.parse({ version: 1, keys: [] }), data => document.parse(JSON.parse(data)));
  async function write(keys: readonly ManagedSshCredentialRecord[], user = false) {
    const result = document.safeParse({ version: 1, keys });
    if (!result.success) throw invalid();
    await file.save(`${JSON.stringify(result.data, null, 2)}\n`);
    publishFileChange(path, user);
    return result.data;
  }
  const store: ReturnType<Factory> = {
    read: () => file.locked(load),
    lookup: key => id.safeParse(key).success ? file.locked(async () => (await load()).keys.find(row => row.id === key) ?? null) : Promise.resolve(null),
    replace: keys => file.locked(() => write(keys)),
    append(record, { maxKeys = 256 } = {}) {
      let committed = false;
      return file.locked(async () => {
        if (!Number.isSafeInteger(maxKeys) || maxKeys < 1) throw new TypeError('Managed SSH credential limit is invalid');
        const { keys } = await load();
        if (keys.length >= maxKeys) throw Object.assign(new Error('Managed SSH credential store is full'), { code: 'MANAGED_SSH_CREDENTIAL_LIMIT' });
        const state = await write([...keys, record], true);
        committed = true;
        return state;
      }).catch(error => {
        if (committed) error.managedSshRecordCommitted = true;
        throw error;
      });
    },
    importCredential: (fingerprint, change) => file.locked(async () => {
      const { keys } = await load();
      const matches = keys.filter(row => row.fingerprint === fingerprint);
      if (matches.length > 1) throw invalid();
      const { result, next, rollback } = await change(matches[0] ?? null);
      if (next !== undefined) {
        const remaining = keys.filter(row => row !== matches[0]);
        try {
          if (next && (next.fingerprint !== fingerprint || remaining.length >= 256)) throw invalid();
          await write(next ? [...remaining, next] : remaining);
        } catch (error) { await rollback?.(); throw error; }
      }
      return result;
    }),
  };
  return Object.freeze(store);
};

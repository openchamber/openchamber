import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { dirname } from 'node:path';
import { binding } from '../../native.js';
import { createHttpsCredentialReference, parseGitCredentialReference } from '../git/credential-resolver.js';
import { withSourceControlFileLock } from './file-lock.js';
import { normalizeSourceControlProviderInstance } from './provider-instance.js';
import { bindingSummary, parseBinding, parseBindingStore } from './binding-contract.js';
import type { BindingDraft, BindingStorageSnapshot, StoredBinding } from './binding-contract.js';
type Create = typeof import('../../../contracts/lib/source-control/binding-storage.js').createBindingStore;
type Store = ReturnType<Create>;
type Repositories = BindingStorageSnapshot['repositories'];
type Entry = Repositories[string];
type Account = Parameters<Store['reconcileAccount']>[0];
const invalid = (cause: unknown) => Object.assign(new Error('Source control binding storage is invalid', { cause }), {
  code: 'INVALID_SOURCE_CONTROL_BINDINGS',
});
const hooks = {
  summary: bindingSummary,
  parse(value: Parameters<typeof parseBinding>[0]) {
    try { return parseBinding(value); } catch (error) { throw invalid(error); }
  },
  reference(value: string) {
    try { return parseGitCredentialReference(value); } catch { return null; }
  },
  matches(provider: string, a: string, b: string) {
    try { return normalizeSourceControlProviderInstance(provider, a) === normalizeSourceControlProviderInstance(provider, b); }
    catch { return false; }
  },
};
const swap = binding<(current: Entry, expected: number, draft: BindingDraft | null, id: string, callbacks: typeof hooks) => Entry>('forges.bindingSwap');
const update = binding<(repos: Repositories, account: Account, callbacks: typeof hooks, replacement?: string) => Entry[]>('forges.bindingUpdate');
export const createBindingStore: Create = ({ filePath, fsImpl = fs, lockWaitMs = 2000 }) => {
  let pending = Promise.resolve();
  async function load(): Promise<BindingStorageSnapshot> {
    let text: string;
    try { text = await fsImpl.readFile(filePath, 'utf8'); }
    catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return { version: 2, repositories: {} };
      throw error;
    }
    const raw = JSON.parse(text);
    try { return parseBindingStore(raw); } catch (error) { throw invalid(error); }
  }
  async function save(state: BindingStorageSnapshot) {
    await fsImpl.mkdir(dirname(filePath), { recursive: true });
    const temp = `${filePath}.${randomUUID()}.tmp`;
    try {
      await fsImpl.writeFile(temp, `${JSON.stringify(state, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
      await fsImpl.chmod(temp, 0o600);
      await fsImpl.rename(temp, filePath);
    } catch (error) {
      await fsImpl.rm(temp, { force: true }).catch(() => undefined);
      throw error;
    }
  }
  function transaction<T>(change: (state: BindingStorageSnapshot) => Promise<T>) {
    const next = pending.then(() => withSourceControlFileLock(`${filePath}.lock`, async () => change(await load()), { fsImpl, waitMs: lockWaitMs }));
    pending = next.then(() => undefined, () => undefined);
    return next;
  }
  const current = (state: BindingStorageSnapshot, id: string) => state.repositories[id] ?? { revision: 0, binding: null };
  function compareAndSwap(id: string, expected: number, draft: BindingDraft): Promise<{ revision: number; binding: StoredBinding }>;
  function compareAndSwap(id: string, expected: number, draft: null): Promise<{ revision: number; binding: null }>;
  function compareAndSwap(id: string, expected: number, draft: BindingDraft | null): Promise<Entry>;
  function compareAndSwap(id: string, expected: number, draft: BindingDraft | null) {
    return transaction(async state => {
      const entry = swap(current(state, id), expected, draft, id, hooks);
      state.repositories[id] = entry;
      await save(state);
      return entry;
    });
  }
  async function apply(state: BindingStorageSnapshot, account: Account, replacement?: string) {
    const changes = update(state.repositories, account, hooks, replacement);
    if (changes.length) await save(state);
    return changes;
  }
  return {
    read: id => transaction(async state => current(state, id)),
    compareAndSwap,
    reconcileAccount: account => transaction(state => apply(state, account)),
    adoptAccount: account => transaction(state => apply(state, account, createHttpsCredentialReference({
      provider: account.provider, instance: account.instance, credentialId: account.accountId,
      credentialRevision: account.credentialRevision, providerUserId: account.providerUserId,
    }))),
  };
};

import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { binding } from '../../native.js';
import { credentialDependency, gitCredentialErrorFields, hasGitCredentialErrorCode } from './input-guards.js';
import { isString } from '../shared/guards.js';
import { createSshCredentialReference, fileIdentity, inspectManagedSshCredential, parseGitCredentialReference,
  removeOwnedFile, snapshotSshPrivateKey, type SshKeySnapshot } from './credential-resolver.js';
import type { ManagedSshCredentialRecord } from './ssh-credential-storage.js';

type Factory = typeof import('../../../contracts/lib/git/credentials.js').createManagedSshInventory;
type Inventory = ReturnType<Factory>;
type Candidate = Pick<SshKeySnapshot, 'sourcePath' | 'sourceIdentity' | 'fingerprint'> & { approvedRoot: string; expiresAt: number };
const candidatesFor = binding<(names: string[]) => string[]>('git.sshCandidates');
const failure = binding<(code: string | undefined, name?: string) => string | null | undefined>('git.sshCandidateFailure');
const safe = /^[A-Za-z0-9_-]{1,200}$/;
const rejected = (reason: string) => ({ status: 'rejected', reason });
function assertCleanup(cleaned: boolean, removed: boolean) {
  if (!cleaned || !removed) throw new Error('Managed SSH credential import cleanup failed');
}
const reasonFor = <E>(error: E, name?: string) => {
  const code = gitCredentialErrorFields(error)?.code;
  const reason = failure(isString(code) ? code : undefined, name);
  if (reason === undefined) throw error;
  return reason;
};
async function copy(snapshot: SshKeySnapshot, path: string, io: typeof fs) {
  const source = await io.open(snapshot.privateKeyPath, constants.O_RDONLY | constants.O_NOFOLLOW);
  let destination: fs.FileHandle | undefined;
  let identity: string | undefined;
  let data: Buffer | undefined;
  try {
    if (fileIdentity(await source.stat()) !== snapshot.snapshotIdentity) throw new Error('Managed SSH key snapshot changed');
    data = await source.readFile();
    destination = await io.open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
    identity = fileIdentity(await destination.stat());
    await destination.writeFile(data);
    await destination.chmod(0o600);
    return identity;
  } catch (error) {
    await destination?.close().catch(() => undefined);
    destination = undefined;
    if (identity && !await removeOwnedFile(path, identity, io)) throw new Error('Managed SSH credential copy rollback failed');
    throw error;
  } finally {
    data?.fill(0);
    await source.close().catch(() => undefined);
    await destination?.close().catch(() => undefined);
  }
}
export const createManagedSshInventory: Factory = ({
  store, snapshotRoot, discoveryRoot, managedKeyRoot, fsImpl = fs, executeFile, passphrases,
  now = Date.now, idFactory = randomUUID, candidateTtlMs = 300000,
} = {}) => {
  if (!store || !snapshotRoot || !discoveryRoot || !managedKeyRoot || !isAbsolute(snapshotRoot) || !isAbsolute(discoveryRoot) || !isAbsolute(managedKeyRoot) ||
    !Number.isSafeInteger(candidateTtlMs) || candidateTtlMs < 1) throw new TypeError('Managed SSH inventory configuration is invalid');
  const candidates = new Map<string, Candidate>();
  const active = new Set<string>();
  const prune = () => {
    const time = now();
    for (const [id, entry] of candidates) if (entry.expiresAt <= time) candidates.delete(id);
  };
  const inspect = async (record: ManagedSshCredentialRecord, deadline = now() + 10000) => {
    if (!safe.test(record.id)) throw new Error('Managed SSH credential ID is invalid');
    const credentialId = createSshCredentialReference(record.id);
    const capability = await inspectManagedSshCredential(record, { snapshotRoot, fsImpl, executeFile, deadline, passphrases });
    return { credentialId, label: 'SSH', fingerprint: record.fingerprint, capability };
  };
  const list = async (keys: readonly ManagedSshCredentialRecord[]) => {
    if (keys.length > 256) throw new Error('Managed SSH inventory exceeds the supported limit');
    const deadline = now() + 10000;
    const credentials = [];
    for (const key of keys) {
      credentials.push(await inspect(key, deadline));
      if (now() >= deadline) throw new Error('Managed SSH inventory timed out');
    }
    return credentials;
  };
  const options = { fsImpl, realpath: fsImpl.realpath, execute: executeFile, snapshotRoot, requirePrivateMode: true, rejectSymlinkPath: true };
  const discover: Inventory['discover'] = async ({ passphrase = '' } = {}) => {
    prune();
    const found: Awaited<ReturnType<Inventory['discover']>>['candidates'] = [];
    let approvedRoot: string;
    let names: string[];
    try {
      const info = await fsImpl.lstat(discoveryRoot);
      if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Managed SSH discovery root is invalid');
      approvedRoot = await fsImpl.realpath(discoveryRoot);
      names = await fsImpl.readdir(approvedRoot);
    } catch (error) {
      if (hasGitCredentialErrorCode(error, ['ENOENT'])) return { status: 'discovered', truncated: false, candidates: [] };
      throw error;
    }
    const ordered = candidatesFor(names).sort((a, b) => a.localeCompare(b));
    const deadline = now() + 10000;
    for (const label of ordered) {
      if (now() >= deadline) throw new Error('Managed SSH credential discovery timed out');
      const privateKeyPath = join(approvedRoot, label);
      const info = await fsImpl.lstat(privateKeyPath).catch(error => error?.code === 'ENOENT' ? null : undefined);
      if (info === null || (info && !info.isFile() && !info.isSymbolicLink())) continue;
      let snapshot: SshKeySnapshot | undefined;
      try {
        snapshot = await snapshotSshPrivateKey({ ...options, privateKeyPath, approvedRoot, deadline, passphrase, operationId: `discover_${idFactory()}` });
        if (!await snapshot.cleanup()) throw new Error('Managed SSH credential discovery cleanup failed');
        const candidateId = `ssh_candidate_${idFactory().replaceAll('-', '_')}`;
        prune();
        if (candidates.size >= 256) {
          const first = candidates.keys().next();
          if (!first.done) candidates.delete(first.value);
        }
        const { sourcePath, sourceIdentity, fingerprint } = snapshot;
        candidates.set(candidateId, { sourcePath, sourceIdentity, fingerprint, approvedRoot, expiresAt: now() + candidateTtlMs });
        found.push({ candidateId, label, fingerprint, capability: { status: 'ready' } });
      } catch (error) {
        if (snapshot && !await snapshot.cleanup()) throw new Error('Managed SSH credential discovery cleanup failed');
        const reason = reasonFor(error, label);
        if (reason) found.push({ label, capability: { status: 'unavailable', reason } });
      }
    }
    return { status: 'discovered', candidates: found, truncated: names.length > 128 };
  };
  const adopt: Inventory['import'] = async ({ candidateId, confirmed, expectedFingerprint, passphrase = '' } = {}) => {
    if (confirmed !== true || !candidateId || !expectedFingerprint || !safe.test(candidateId) || !/^SHA256:[A-Za-z0-9+/]{43}=?$/.test(expectedFingerprint)) {
      throw new Error('Managed SSH credential import is invalid');
    }
    prune();
    const candidate = candidates.get(candidateId);
    if (!candidate || candidate.expiresAt <= now()) return rejected('candidate-expired');
    if (active.has(candidateId)) return rejected('candidate-unavailable');
    if (candidate.fingerprint !== expectedFingerprint) return rejected('fingerprint-mismatch');
    active.add(candidateId);
    let snapshot: SshKeySnapshot | undefined;
    let managed: { path: string; identity: string } | undefined;
    let committed = false;
    let passphraseId: string | undefined;
    try {
      try {
        snapshot = await snapshotSshPrivateKey({ ...options, privateKeyPath: candidate.sourcePath, approvedRoot: candidate.approvedRoot,
          expectedSourceIdentity: candidate.sourceIdentity, deadline: now() + 10000, passphrase, operationId: `import_${idFactory()}` });
      } catch (error) {
        candidates.delete(candidateId);
        return rejected(reasonFor(error) ?? 'candidate-unavailable');
      }
      if (snapshot.fingerprint !== expectedFingerprint) {
        candidates.delete(candidateId);
        return rejected('candidate-changed');
      }
      await fsImpl.mkdir(managedKeyRoot, { recursive: true, mode: 0o700 });
      const info = await fsImpl.lstat(managedKeyRoot);
      if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Managed SSH private key directory is invalid');
      if (process.platform !== 'win32') await fsImpl.chmod(managedKeyRoot, 0o700);
      const id = `ssh_${idFactory().replaceAll('-', '_')}`;
      const path = join(managedKeyRoot, `${id}.key`);
      managed = { path, identity: await copy(snapshot, path, fsImpl) };
      if (snapshot.askpassEnv) {
        passphraseId = `cred_${idFactory().replaceAll('-', '_')}`;
        await credentialDependency(passphrases, 'create').create(passphraseId, passphrase);
      }
      if (!await snapshot.cleanup()) throw new Error('Managed SSH credential import cleanup failed');
      snapshot = undefined;
      const record: ManagedSshCredentialRecord = { id, privateKeyPath: path, fingerprint: expectedFingerprint };
      if (passphraseId) record.passphraseCredentialId = passphraseId;
      let state;
      try { state = await store.append(record); }
      catch (error) {
        if (gitCredentialErrorFields(error)?.managedSshRecordCommitted === true) {
          committed = true;
          candidates.delete(candidateId);
          throw error;
        }
        if (!await removeOwnedFile(path, managed.identity, fsImpl)) throw new Error('Managed SSH credential import rollback failed');
        managed = undefined;
        if (hasGitCredentialErrorCode(error, ['MANAGED_SSH_CREDENTIAL_LIMIT'])) return rejected('inventory-full');
        throw error;
      }
      committed = true;
      candidates.delete(candidateId);
      const credentials = await list(state.keys);
      const selectedCredential = credentials.find(item => item.credentialId === createSshCredentialReference(id));
      if (!selectedCredential) throw new Error('Imported managed SSH credential is unavailable');
      return { status: 'imported', credentials, selectedCredential };
    } finally {
      active.delete(candidateId);
      const cleaned = !snapshot || await snapshot.cleanup();
      const removed = committed || !managed || await removeOwnedFile(managed.path, managed.identity, fsImpl);
      if (!committed && passphraseId) await credentialDependency(passphrases, 'remove').remove(passphraseId);
      assertCleanup(cleaned, removed);
    }
  };
  const api: Inventory = {
    discover, import: adopt,
    inventory: async () => ({ status: 'available', credentials: await list((await store.read()).keys) }),
    async assertAvailable(id) {
      let ref;
      try { ref = parseGitCredentialReference(id); }
      catch { throw new Error('Managed SSH credential reference is invalid'); }
      if (ref.transport !== 'ssh') throw new Error('Managed SSH credential reference is required');
      const record = await store.lookup(ref.keyId);
      if (!record || (await inspect(record)).capability.status !== 'ready') {
        throw new Error('Managed SSH credential is unavailable. Configure it on the connected server or explicitly select System transport.');
      }
    },
    async presentation(id, deadline = now() + 10000) {
      let ref;
      try { ref = parseGitCredentialReference(id); } catch { return null; }
      if (ref.transport !== 'ssh') return null;
      const record = await store.lookup(ref.keyId);
      if (!record || (await inspect(record, deadline)).capability.status !== 'ready') return null;
      return Object.freeze({ fingerprint: record.fingerprint });
    },
  };
  return Object.freeze(api);
};

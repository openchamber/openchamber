import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import { withSourceControlFileLock } from '../source-control/file-lock.js';
import { createReadHold, HELD_READ_LOCK_WAIT_MS } from '../source-control/storage-read-hold.test-support.js';
import { createContributorProvenanceStore } from './contributor-provenance-storage.js';
import { createManagedSshCredentialStore } from './ssh-credential-storage.js';
import { createGitIdentityStore } from './identity-storage.js';
import type { ProvenanceGitPaths } from './contributor-provenance-storage.js';
import type { StorageFixtureRequest } from '../source-control/storage-read-hold.test-support.js';

const [kind, filePath] = process.argv.slice(2);
const lockPath = `${filePath}.lock`;
const hold = createReadHold(filePath, lockPath);
const fsImpl = {
  ...fs,
  open: async (...args: Parameters<typeof fs.open>) => {
    hold.beforeRead(args[0]);
    return fs.open(...args).catch((error: NodeJS.ErrnoException) => {
      hold.noteBusyLock(args[0], error);
      throw error;
    });
  },
};
function openSync(...args: Parameters<typeof fsSync.openSync>) {
  hold.beforeRead(args[0]);
  try {
    return fsSync.openSync(...args);
  } catch (error) {
    if (error instanceof Error) hold.noteBusyLock(args[0], error);
    throw error;
  }
}
const syncFsImpl = {
  ...fsSync,
  constants: fsSync.constants,
  openSync,
};
type FixtureStoreOptions = Pick<NonNullable<Parameters<typeof createManagedSshCredentialStore>[0]>, 'filePath' | 'lockWaitMs'>;
const options: FixtureStoreOptions = { lockWaitMs: kind === 'ssh' ? 500 : HELD_READ_LOCK_WAIT_MS };
if (filePath !== undefined) options.filePath = filePath;
const stores = {
  provenance: () => createContributorProvenanceStore({
    ...options,
    fsImpl,
    resolveRepositoryIdentity: async () => ({ supported: true, repositoryId: 'repo_one' }),
    resolveGitPaths: async (directory) => {
      const paths: ProvenanceGitPaths = { supported: true, bare: false };
      if (directory !== undefined) paths.gitDirectory = directory;
      return paths;
    },
  }),
  ssh: () => createManagedSshCredentialStore({ ...options, fsImpl }),
  identity: () => createGitIdentityStore({ ...options, fsImpl: syncFsImpl }),
};
type FixtureStoreFactory = typeof stores[keyof typeof stores];
const storeFactory = (factories: Record<string, FixtureStoreFactory>, name: string | undefined) =>
  factories[String(name)]?.();
const store = storeFactory(stores, kind);
const releases = new Map<string, () => void>();

type StorageProcessMessage = StorageFixtureRequest & { id: string };
const send = process.send?.bind(process);
if (!send) throw new TypeError('Storage fixture requires an IPC channel');

const hasErrorFields = (value: unknown): value is { code?: unknown; status?: unknown; message?: unknown; current?: unknown } =>
  value !== null && value !== undefined;
const hasStoreField = (value: unknown): value is Record<string, unknown> => value !== null && value !== undefined;
const runMethod = <Target>(target: Target, method: string, args: NonNullable<StorageFixtureRequest['args']>) => {
  if (!hasStoreField(target)) throw new TypeError(`Cannot read properties of ${target} (reading '${method}')`);
  const handler = target[method];
  if (!(handler instanceof Function)) throw new TypeError('store[method] is not a function');
  return Function.prototype.apply.call(handler, target, [...args]);
};

process.on('message', async ({ id, method, args = [] }: StorageProcessMessage) => {
  try {
    let value;
    if (method === 'hold-next-read') {
      hold.arm();
    } else if (method === 'hold-lock') {
      value = await withSourceControlFileLock(lockPath, async () => {
        send({ event: 'locked', id });
        await new Promise<void>((resolve) => releases.set(id, resolve));
      });
    } else {
      value = await runMethod(store, method, args);
    }
    send({ id, ok: true, value });
  } catch (error) {
    if (!hasErrorFields(error)) throw new TypeError(`Cannot read properties of ${error} (reading 'code')`);
    send({
      id,
      ok: false,
      error: { code: error.code, status: error.status, message: error.message, current: error.current },
    });
  } finally {
    releases.delete(id);
  }
});
send({ event: 'ready' });

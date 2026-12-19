import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { directoryReachability, directoryUnreachableError } from '../directory-reachability/index.js';
import { completeWorktreeCheckoutHydration, getWorktreeBootstrapGateStatus, getWorktreeBootstrapStatus } from './service.js';
import { createWorktreeBootstrapStore } from './worktree-bootstrap-storage.js';

const directories = [];
const temporaryDirectory = async (prefix) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  directories.push(directory);
  return directory;
};
const gitAvailable = () => {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

describe('worktree bootstrap storage', () => {
  it('holds other folders at most one short wait behind one that does not answer, and reads it once it does', { timeout: 15_000 }, async () => {
    const directory = await temporaryDirectory('worktree-bootstrap-offline-');
    const offline = path.join(directory, 'nas');
    const local = path.join(directory, 'local');
    await fs.mkdir(offline);
    await fs.mkdir(local);
    const filePath = path.join(directory, 'bootstrap.json');
    const failure = await createWorktreeBootstrapStore({ filePath }).write(offline, {
      status: 'failed', phase: 'directory-created', error: 'Failed', errorCode: 'UNKNOWN', updatedAt: 1,
    });
    const waits = (target) => path.basename(String(target)) === 'nas';
    const fsImpl = { ...fs, realpath: (target) => (waits(target) ? new Promise(() => {}) : fs.realpath(target)) };
    const store = createWorktreeBootstrapStore({ filePath, fsImpl });
    const original = directoryReachability.assertReachable;
    const spy = vi.spyOn(directoryReachability, 'assertReachable').mockImplementation(async (target) => {
      if (waits(target)) throw directoryUnreachableError(target);
      return original(target);
    });
    try {
      await getWorktreeBootstrapGateStatus(offline, { bootstrapStore: store });
      const written = { status: 'ready', phase: 'setup-ready', error: null, updatedAt: 2 };
      await expect(store.write(local, written)).resolves.toMatchObject(written);
      spy.mockRestore();
      const startedAt = Date.now();
      const stalled = [1, 2, 3].map(() => expect(store.read(offline)).rejects.toMatchObject({ code: 'DIRECTORY_UNREACHABLE' }));
      await expect(store.write(local, written)).resolves.toMatchObject(written);
      expect(Date.now() - startedAt).toBeLessThan(5000);
      await Promise.all(stalled);
    } finally {
      spy.mockRestore();
    }
    await expect(getWorktreeBootstrapGateStatus(offline, { bootstrapStore: createWorktreeBootstrapStore({ filePath }) }))
      .resolves.toMatchObject(failure);
  });

  it('forgets a failed checkout after its directory disappears, including the cached gate state', async () => {
    const directory = await temporaryDirectory('worktree-bootstrap-orphan-');
    const checkout = path.join(directory, 'checkout');
    await fs.mkdir(checkout);
    const store = createWorktreeBootstrapStore({ filePath: path.join(directory, 'bootstrap.json') });
    const failure = await store.write(checkout, {
      status: 'failed', phase: 'directory-created', error: 'Failed', errorCode: 'UNKNOWN', updatedAt: 1,
    });
    await expect(getWorktreeBootstrapGateStatus(checkout, { bootstrapStore: store })).resolves.toEqual(failure);
    await fs.rmdir(checkout);

    await Promise.all([1, 2, 3].map(() => getWorktreeBootstrapStatus(checkout, { bootstrapStore: store })));
    await expect(getWorktreeBootstrapStatus(checkout, { bootstrapStore: store }))
      .resolves.toMatchObject({ status: 'ready', error: null });
    await expect(store.read(checkout)).resolves.toBeNull();
    await expect(getWorktreeBootstrapGateStatus(checkout, { bootstrapStore: store }))
      .resolves.toMatchObject({ status: 'ready', error: null });
  });

  it('forgets a cached failure after another store prunes the missing checkout', async () => {
    const directory = await temporaryDirectory('worktree-bootstrap-external-prune-');
    const checkout = path.join(directory, 'checkout');
    await fs.mkdir(checkout);
    const filePath = path.join(directory, 'bootstrap.json');
    const first = createWorktreeBootstrapStore({ filePath });
    const second = createWorktreeBootstrapStore({ filePath });
    const failure = await first.write(checkout, {
      status: 'failed', phase: 'directory-created', error: 'Failed', errorCode: 'UNKNOWN', updatedAt: 1,
    });
    await expect(getWorktreeBootstrapGateStatus(checkout, { bootstrapStore: first })).resolves.toEqual(failure);
    await fs.rmdir(checkout);
    await expect(second.remove(checkout, { ifMissingFailed: true })).resolves.toBe(true);

    await expect(getWorktreeBootstrapStatus(checkout, { bootstrapStore: first }))
      .resolves.toMatchObject({ status: 'ready', error: null });
    await expect(getWorktreeBootstrapGateStatus(checkout, { bootstrapStore: first }))
      .resolves.toMatchObject({ status: 'ready', error: null });
  });

  it('opens the gate for a cached failure once its directory is deleted', async () => {
    const directory = await temporaryDirectory('worktree-bootstrap-gate-orphan-');
    const checkout = path.join(directory, 'checkout');
    await fs.mkdir(checkout);
    const store = createWorktreeBootstrapStore({ filePath: path.join(directory, 'bootstrap.json') });
    const failure = await store.write(checkout, {
      status: 'failed', phase: 'directory-created', error: 'Failed', errorCode: 'UNKNOWN', updatedAt: 1,
    });
    await expect(getWorktreeBootstrapGateStatus(checkout, { bootstrapStore: store })).resolves.toEqual(failure);

    await fs.rmdir(checkout);

    await expect(getWorktreeBootstrapGateStatus(checkout, { bootstrapStore: store }))
      .resolves.toMatchObject({ status: 'ready', error: null });
    await expect(store.read(checkout)).resolves.toBeNull();
  });

  it('keeps failing a cached failure whose directory still exists', async () => {
    const directory = await temporaryDirectory('worktree-bootstrap-gate-present-');
    const checkout = path.join(directory, 'checkout');
    await fs.mkdir(checkout);
    const store = createWorktreeBootstrapStore({ filePath: path.join(directory, 'bootstrap.json') });
    const failure = await store.write(checkout, {
      status: 'failed', phase: 'directory-created', error: 'Failed', errorCode: 'UNKNOWN', updatedAt: 1,
    });
    await expect(getWorktreeBootstrapGateStatus(checkout, { bootstrapStore: store })).resolves.toEqual(failure);
    await expect(getWorktreeBootstrapGateStatus(checkout, { bootstrapStore: store })).resolves.toEqual(failure);

    await expect(store.read(checkout)).resolves.toEqual(failure);
  });

  it('forgets a removed failed checkout on the first gated request after restart', async () => {
    const directory = await temporaryDirectory('worktree-bootstrap-orphan-restart-');
    const checkout = path.join(directory, 'checkout');
    const filePath = path.join(directory, 'bootstrap.json');
    const store = createWorktreeBootstrapStore({ filePath, maxRecords: 1 });
    await store.write(checkout, {
      status: 'failed', phase: 'directory-created', error: 'Failed', errorCode: 'UNKNOWN', updatedAt: 1,
    });

    await expect(getWorktreeBootstrapGateStatus(checkout, { bootstrapStore: createWorktreeBootstrapStore({ filePath }) }))
      .resolves.toMatchObject({ status: 'ready', error: null });
    await expect(store.read(checkout)).resolves.toBeNull();
    await expect(store.write(path.join(directory, 'next'), {
      status: 'pending', phase: 'directory-created', error: null, updatedAt: 2,
    })).resolves.toMatchObject({ status: 'pending' });
  });

  it('retains failures when the filesystem cannot confirm the checkout is gone', async () => {
    const directory = await temporaryDirectory('worktree-bootstrap-unreadable-checkout-');
    const checkout = path.join(directory, 'checkout');
    const filePath = path.join(directory, 'bootstrap.json');
    const store = createWorktreeBootstrapStore({ filePath });
    const failure = await store.write(checkout, {
      status: 'failed', phase: 'directory-created', error: 'Failed', errorCode: 'UNKNOWN', updatedAt: 1,
    });
    const denied = createWorktreeBootstrapStore({ filePath, fsImpl: {
      ...fs, lstat: async (target, options) => {
        if (target.toLowerCase() === checkout.toLowerCase()) throw Object.assign(new Error('Denied'), { code: 'EACCES' });
        return fs.lstat(target, options);
      },
    } });

    await expect(denied.remove(checkout, { ifMissingFailed: true })).rejects.toMatchObject({ code: 'EACCES' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(getWorktreeBootstrapGateStatus(checkout, { bootstrapStore: denied })).resolves.toEqual(failure);
    } finally {
      warn.mockRestore();
    }
    await expect(store.read(checkout)).resolves.toEqual(failure);
  });

  it('does not remove a newer pending record when pruning an old failure', async () => {
    const directory = await temporaryDirectory('worktree-bootstrap-orphan-race-');
    const checkout = path.join(directory, 'checkout');
    const filePath = path.join(directory, 'bootstrap.json');
    const first = createWorktreeBootstrapStore({ filePath });
    const second = createWorktreeBootstrapStore({ filePath });
    await first.write(checkout, {
      status: 'failed', phase: 'directory-created', error: 'Failed', errorCode: 'UNKNOWN', updatedAt: 1,
    });
    const pending = { status: 'pending', phase: 'directory-created', error: null, updatedAt: 2 };
    await second.write(checkout, pending);

    await expect(first.remove(checkout, { ifMissingFailed: true })).resolves.toBe(false);
    await expect(second.read(checkout)).resolves.toEqual(pending);
  });

  it('persists status by directory fingerprint without writing the directory', async () => {
    const dataDirectory = await temporaryDirectory('worktree-bootstrap-store-');
    const filePath = path.join(dataDirectory, 'bootstrap.json');
    const directory = '/private/worktrees/feature-one';
    const store = createWorktreeBootstrapStore({ filePath });
    const status = { status: 'ready', phase: 'setup-ready', error: null, updatedAt: 12 };

    await store.write(directory, status);

    await expect(createWorktreeBootstrapStore({ filePath }).read(directory)).resolves.toEqual(status);
    expect(await fs.readFile(filePath, 'utf8')).not.toContain(directory);
    expect((await fs.stat(filePath)).mode & 0o777).toBe(0o600);
  });

  it('makes room only by evicting ready records, never a failure that blocks a worktree', async () => {
    const dataDirectory = await temporaryDirectory('worktree-bootstrap-capacity-');
    const filePath = path.join(dataDirectory, 'bootstrap.json');
    const store = createWorktreeBootstrapStore({ filePath, maxRecords: 2 });
    const failed = { status: 'failed', phase: 'git-ready', error: 'x', errorCode: 'TRANSPORT_FAILED', updatedAt: 1 };
    await store.write('/worktrees/broken', failed);
    await store.write('/worktrees/ready', { status: 'ready', phase: 'setup-ready', error: null, updatedAt: 2 });

    await store.write('/worktrees/new', { status: 'ready', phase: 'setup-ready', error: null, updatedAt: 3 });
    await expect(store.read('/worktrees/broken')).resolves.toMatchObject({ status: 'failed' });
    await expect(store.read('/worktrees/ready')).resolves.toBeNull();

    await store.write('/worktrees/other-broken', failed).catch(() => {});
    await expect(store.read('/worktrees/broken')).resolves.toMatchObject({ status: 'failed' });
  });

  it('stores only bounded public bootstrap errors', async () => {
    const dataDirectory = await temporaryDirectory('worktree-bootstrap-errors-');
    const filePath = path.join(dataDirectory, 'bootstrap.json');
    const directory = '/private/worktrees/feature-errors';
    const store = createWorktreeBootstrapStore({ filePath });

    const stored = await store.write(directory, {
      status: 'failed',
      phase: 'git-ready',
      error: 'Failed at /private/worktrees/feature-errors with token_secret',
      errorCode: 'TRANSPORT_FAILED',
      updatedAt: 12,
      hydration: {
        status: 'failed',
        submodules: [{
          path: 'vendor/module',
          status: 'failed',
          endpoint: { displayUrl: 'git@example.com:owner/module.git', fingerprint: 'module_fingerprint' },
          error: { code: 'TRANSPORT_FAILED', message: 'token_secret process output' },
        }],
        lfs: [],
      },
    });

    expect(stored.error).toBe('Worktree checkout hydration failed');
    const encoded = await fs.readFile(filePath, 'utf8');
    expect(encoded).not.toContain(directory);
    expect(encoded).not.toContain('git@example.com');
    expect(encoded).not.toContain('token_secret');
    expect(encoded).not.toContain('process output');
    await expect(createWorktreeBootstrapStore({ filePath }).read(directory)).resolves.toMatchObject({
      hydration: { submodules: [{ path: 'vendor/module', error: { message: 'Worktree checkout hydration failed' } }] },
    });
  });

  it('stores a hydration failure whose endpoint path has percent-encoded spaces', async () => {
    const dataDirectory = await temporaryDirectory('worktree-bootstrap-space-endpoint-');
    const store = createWorktreeBootstrapStore({ filePath: path.join(dataDirectory, 'bootstrap.json') });
    const displayUrl = 'https://dev.azure.com/org/CRM%202.0/_git/CRM%20Module';
    await store.write(path.join(dataDirectory, 'azure'), {
      status: 'failed', phase: 'directory-created', error: 'Hydration failed',
      errorCode: 'AUTHENTICATION_REQUIRED', updatedAt: 1,
      hydration: {
        status: 'authorization-required',
        submodules: [{
          path: 'vendor/module', status: 'authorization-required',
          endpoint: { displayUrl, fingerprint: 'module_fingerprint' },
          error: { code: 'AUTHENTICATION_REQUIRED', message: 'Grant required' },
        }],
        lfs: [],
      },
    });
    await expect(store.read(path.join(dataDirectory, 'azure'))).resolves.toMatchObject({
      hydration: { submodules: [{ endpoint: { displayUrl } }] },
    });
  });

  it('round-trips a checkout with too many files to inspect with its own public message', async () => {
    const dataDirectory = await temporaryDirectory('worktree-bootstrap-too-large-');
    const filePath = path.join(dataDirectory, 'bootstrap.json');
    const failure = { code: 'CHECKOUT_TOO_LARGE', message: 'Checkout has too many files to inspect' };
    await createWorktreeBootstrapStore({ filePath }).write('/worktrees/large', {
      status: 'failed', phase: 'directory-created', error: failure.message, errorCode: failure.code, updatedAt: 12,
      hydration: { status: 'invalid', submodules: [], lfs: [{ path: '.', status: 'invalid', error: failure }] },
    });

    await expect(createWorktreeBootstrapStore({ filePath }).read('/worktrees/large')).resolves.toMatchObject({
      status: 'failed', errorCode: 'CHECKOUT_TOO_LARGE', error: 'Worktree checkout has too many files to inspect',
      hydration: { lfs: [{ status: 'invalid', error: { code: 'CHECKOUT_TOO_LARGE' } }] },
    });
  });

  it('turns a restarted pending bootstrap into a git-ready repair blocker without resuming it', async () => {
    if (!gitAvailable()) return;
    const dataDirectory = await temporaryDirectory('worktree-bootstrap-restart-');
    const repository = await temporaryDirectory('worktree-bootstrap-repository-');
    const worktree = await temporaryDirectory('worktree-bootstrap-checkout-');
    execFileSync('git', ['init', '-b', 'main'], { cwd: repository, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repository });
    execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: repository });
    await fs.writeFile(path.join(repository, 'README.md'), '# Test\n');
    execFileSync('git', ['add', 'README.md'], { cwd: repository });
    execFileSync('git', ['commit', '-m', 'initial'], { cwd: repository, stdio: 'ignore' });
    await fs.rm(worktree, { recursive: true, force: true });
    execFileSync('git', ['worktree', 'add', '-b', 'feature/restart', worktree, 'HEAD'], {
      cwd: repository, stdio: 'ignore',
    });
    const store = createWorktreeBootstrapStore({ filePath: path.join(dataDirectory, 'bootstrap.json') });
    await store.write(worktree, {
      status: 'pending', phase: 'directory-created', error: null, updatedAt: 1,
    });

    const result = await getWorktreeBootstrapStatus(worktree, { bootstrapStore: store });

    expect(result).toMatchObject({
      status: 'failed',
      phase: 'git-ready',
      errorCode: 'OUTCOME_UNKNOWN',
      error: expect.stringContaining('repair'),
    });
    await expect(store.read(worktree)).resolves.toEqual(result);
  });

  it('reads a populated checkout with no durable record as ready and writes nothing', async () => {
    if (!gitAvailable()) return;
    const dataDirectory = await temporaryDirectory('worktree-bootstrap-missing-');
    const repository = await temporaryDirectory('worktree-bootstrap-missing-repository-');
    const worktree = await temporaryDirectory('worktree-bootstrap-missing-checkout-');
    execFileSync('git', ['init', '-b', 'main'], { cwd: repository, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repository });
    execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: repository });
    await fs.writeFile(path.join(repository, 'README.md'), '# Test\n');
    execFileSync('git', ['add', 'README.md'], { cwd: repository });
    execFileSync('git', ['commit', '-m', 'initial'], { cwd: repository, stdio: 'ignore' });
    await fs.rm(worktree, { recursive: true, force: true });
    execFileSync('git', ['worktree', 'add', '-b', 'feature/missing', worktree, 'HEAD'], {
      cwd: repository, stdio: 'ignore',
    });
    const store = createWorktreeBootstrapStore({ filePath: path.join(dataDirectory, 'bootstrap.json') });

    const result = await getWorktreeBootstrapStatus(worktree, { bootstrapStore: store });

    expect(result).toMatchObject({ status: 'ready', phase: 'setup-ready' });
    await expect(store.read(worktree)).resolves.toBeNull();
  });

  it('closes a checkout that failed before a restart from the first gated request', async () => {
    const dataDirectory = await temporaryDirectory('worktree-bootstrap-gate-');
    const broken = path.join(dataDirectory, 'broken');
    const healthy = path.join(dataDirectory, 'healthy');
    await fs.mkdir(broken);
    const filePath = path.join(dataDirectory, 'bootstrap.json');
    // Written by the previous run: this process holds nothing in memory for it.
    await createWorktreeBootstrapStore({ filePath }).write(broken, {
      status: 'failed', phase: 'git-ready', error: 'Setup failed', errorCode: 'UNKNOWN', updatedAt: 1,
    });
    const store = createWorktreeBootstrapStore({ filePath });
    const reads = [];
    const bootstrapStore = { ...store, read: (directory) => { reads.push(directory); return store.read(directory); } };

    const first = await Promise.all([1, 2, 3].map(() => getWorktreeBootstrapGateStatus(broken, { bootstrapStore })));
    expect(first.map((status) => status.status)).toEqual(['failed', 'failed', 'failed']);
    await expect(getWorktreeBootstrapGateStatus(broken, { bootstrapStore })).resolves.toMatchObject({ status: 'failed' });
    await expect(getWorktreeBootstrapGateStatus(healthy, { bootstrapStore })).resolves.toMatchObject({ status: 'ready' });
    await expect(getWorktreeBootstrapGateStatus(healthy, { bootstrapStore })).resolves.toMatchObject({ status: 'ready' });
    // One read of the file per folder, then memory only.
    expect(reads).toHaveLength(2);
  });

  it('leaves the gate open when the file cannot be read, and reads it once', async () => {
    const directory = path.join(await temporaryDirectory('worktree-bootstrap-gate-broken-'), 'checkout');
    let reads = 0;
    const bootstrapStore = { read: async () => { reads += 1; throw new Error('storage is invalid'); } };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(getWorktreeBootstrapGateStatus(directory, { bootstrapStore })).resolves.toMatchObject({ status: 'ready' });
      await expect(getWorktreeBootstrapGateStatus(directory, { bootstrapStore })).resolves.toMatchObject({ status: 'ready' });
      expect(reads).toBe(1);
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
  });

  it('completes only hydration-owned failures and publishes the transition in memory', async () => {
    const dataDirectory = await temporaryDirectory('worktree-bootstrap-complete-');
    const hydrationWorktree = path.join(dataDirectory, 'hydration-repair');
    const unrelatedWorktree = path.join(dataDirectory, 'setup-failure');
    const store = createWorktreeBootstrapStore({ filePath: path.join(dataDirectory, 'bootstrap.json') });
    await store.write(hydrationWorktree, {
      status: 'failed', phase: 'directory-created', error: 'Hydration failed',
      errorCode: 'AUTHENTICATION_REQUIRED', updatedAt: 1,
      hydration: {
        status: 'authorization-required',
        submodules: [{
          path: 'vendor/module', status: 'authorization-required',
          endpoint: { displayUrl: 'https://modules.example/module.git', fingerprint: 'module_fingerprint' },
          error: { code: 'AUTHENTICATION_REQUIRED', message: 'Grant required' },
        }],
        lfs: [],
      },
    });
    const unrelated = {
      status: 'failed', phase: 'git-ready', error: 'Setup failed', errorCode: 'UNKNOWN', updatedAt: 2,
    };
    const persistedUnrelated = await store.write(unrelatedWorktree, unrelated);

    await expect(completeWorktreeCheckoutHydration(hydrationWorktree, { bootstrapStore: store }))
      .resolves.toMatchObject({ status: 'ready', phase: 'setup-ready', error: null });
    await expect(getWorktreeBootstrapStatus(hydrationWorktree, { bootstrapStore: store }))
      .resolves.toMatchObject({ status: 'ready', phase: 'setup-ready' });
    await expect(completeWorktreeCheckoutHydration(unrelatedWorktree, { bootstrapStore: store })).resolves.toBeNull();
    await expect(store.read(unrelatedWorktree)).resolves.toEqual(persistedUnrelated);
  });

  it('drops the OpenCode location of a repaired checkout while it is still recorded as failed', async () => {
    const dataDirectory = await temporaryDirectory('worktree-bootstrap-complete-reset-');
    const repaired = path.join(dataDirectory, 'hydration-repair');
    const healthy = path.join(dataDirectory, 'healthy');
    const store = createWorktreeBootstrapStore({ filePath: path.join(dataDirectory, 'bootstrap.json') });
    await store.write(repaired, {
      status: 'failed', phase: 'directory-created', error: 'Hydration failed',
      errorCode: 'TIMEOUT', updatedAt: 1,
      hydration: {
        status: 'cancelled',
        submodules: [{
          path: 'vendor/slow', status: 'cancelled',
          endpoint: { displayUrl: 'https://modules.example/slow.git', fingerprint: 'slow_fingerprint' },
          error: { code: 'TIMEOUT', message: 'Checkout hydration timed out' },
        }],
        lfs: [],
      },
    });
    await store.write(healthy, { status: 'ready', phase: 'setup-ready', error: null, updatedAt: 2 });
    const statusAtDisposal = [];
    const disposeInstance = async (directory) => {
      statusAtDisposal.push((await store.read(directory))?.status);
      throw new Error('OpenCode is not running');
    };

    await expect(completeWorktreeCheckoutHydration(repaired, { bootstrapStore: store, disposeInstance }))
      .resolves.toMatchObject({ status: 'ready', phase: 'setup-ready' });
    await expect(completeWorktreeCheckoutHydration(healthy, { bootstrapStore: store, disposeInstance }))
      .resolves.toBeNull();

    expect(statusAtDisposal).toEqual(['failed']);
  });

  it('serializes hydration completion across store instances', async () => {
    const dataDirectory = await temporaryDirectory('worktree-bootstrap-complete-race-');
    const worktree = path.join(dataDirectory, 'hydration-repair');
    const filePath = path.join(dataDirectory, 'bootstrap.json');
    const first = createWorktreeBootstrapStore({ filePath });
    const second = createWorktreeBootstrapStore({ filePath });
    await first.write(worktree, {
      status: 'failed', phase: 'git-ready', error: 'Hydration failed',
      errorCode: 'TRANSPORT_FAILED', updatedAt: 1,
      hydration: {
        status: 'failed',
        submodules: [{ path: 'vendor/module', status: 'failed', error: { code: 'TRANSPORT_FAILED', message: 'Failed' } }],
        lfs: [],
      },
    });

    const completions = await Promise.all([first.completeHydration(worktree), second.completeHydration(worktree)]);

    expect(completions.filter(Boolean)).toHaveLength(1);
    await expect(first.read(worktree)).resolves.toMatchObject({ status: 'ready', phase: 'setup-ready' });
  });

  it('keeps non-hydration TRANSPORT_FAILED distinct from checkout hydration failures', async () => {
    const dataDirectory = await temporaryDirectory('worktree-bootstrap-promisor-message-');
    const filePath = path.join(dataDirectory, 'bootstrap.json');
    const store = createWorktreeBootstrapStore({ filePath });
    const worktree = path.join(dataDirectory, 'partial-wt');

    const stored = await store.write(worktree, {
      status: 'failed',
      phase: 'directory-created',
      error: 'Raw error with /private/path and https://user:secret@example.com/org/repo.git',
      errorCode: 'TRANSPORT_FAILED',
      updatedAt: 21,
    });

    expect(stored.error).toBe('Worktree files could not be downloaded from the partial-clone source');
    expect(stored.error).not.toContain('hydration');
    const encoded = await fs.readFile(filePath, 'utf8');
    expect(encoded).not.toContain('/private/path');
    expect(encoded).not.toContain('secret');
  });

  it('atomically recovers a matching pre-checkout failure and rejects mismatched or invalid transitions', async () => {
    const dataDirectory = await temporaryDirectory('worktree-bootstrap-recover-failure-');
    const filePath = path.join(dataDirectory, 'bootstrap.json');
    const store = createWorktreeBootstrapStore({ filePath });
    const worktree = path.join(dataDirectory, 'repaired-wt');
    const expected = await store.write(worktree, {
      status: 'failed',
      phase: 'directory-created',
      error: 'Worktree files could not be downloaded from the partial-clone source',
      errorCode: 'TRANSPORT_FAILED',
      updatedAt: 10,
    });
    const stale = { ...expected, updatedAt: 9 };
    const ready = { status: 'ready', phase: 'setup-ready', error: null, updatedAt: 20 };

    await expect(store.recoverFailure(worktree, stale, ready)).resolves.toBeNull();
    await expect(store.read(worktree)).resolves.toEqual(expected);

    await expect(store.recoverFailure(worktree, expected, ready)).resolves.toEqual(ready);
    await expect(store.read(worktree)).resolves.toEqual(ready);
    await expect(store.recoverFailure(worktree, expected, ready)).resolves.toBeNull();
  });
});

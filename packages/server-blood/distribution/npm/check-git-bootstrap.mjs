import assert from 'node:assert/strict';
import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const dir = await mkdtemp(join(tmpdir(), 'git-boot-'));
const api = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/git/index.js')));
try {
  const alias = join(dir, 'alias');
  await symlink(dir, alias, 'dir');
  let reads = 0;
  const writes = [];
  const bootstrapStore = {
    async read() { reads++; return { status: 'pending', phase: 'directory-created' }; },
    async write(key, state) { assert.equal(key, dir); writes.push(state); return state; },
    async remove() { return false; },
  };
  const gate = key => api.getWorktreeBootstrapGateStatus(key, { bootstrapStore });
  const [a, b] = await Promise.all([gate(alias), gate(dir)]);
  assert.equal(a, b);
  assert.equal(writes[0], a);
  assert.equal(a.errorCode, 'OUTCOME_UNKNOWN');
  assert.equal(reads, 1);
  const failed = { status: 'failed', phase: 'git-ready', hydration: { status: 'failed' } };
  bootstrapStore.read = async () => failed;
  assert.equal(await api.getWorktreeBootstrapStatus(alias, { bootstrapStore }), failed);
  let disposed = 0;
  const ready = await api.completeWorktreeCheckoutHydration(dir, { disposeInstance: async () => { disposed++; } });
  assert.equal(disposed, 1);
  assert.equal(ready.status, 'ready');
  assert.equal(await gate(alias), ready);
  assert.equal(await api.completeWorktreeCheckoutHydration(dir), null);
  await api.waitForActiveWorktreeBootstrap(dir);
  await api.waitForWorktreeRemoval(dir);
  await assert.rejects(api.getWorktreeBootstrapStatus(''), /Worktree directory is required/);
  console.log(JSON.stringify({ reads, disposed, blocked: a.phase, completed: ready.phase }));
} finally { await rm(dir, { recursive: true, force: true }); }

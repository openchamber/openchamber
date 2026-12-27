import { randomUUID } from 'node:crypto';
import { existsSync, linkSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { openOrchestrator } from '../orchestrator/database.js';
import { createLeadActions } from '../session-lead/actions.js';
import { createLeadJournal } from '../session-lead/journal.js';
import { artifactPrompt, captureArtifacts, discardStagedArtifacts, readArtifact, saveArtifacts } from './artifacts.js';
import { createPoolRuntime } from './runtime.js';
import { createPoolStore } from './store.js';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
const file = { kind: 'screenshot', label: 'Preview', name: 'proof.png' };
const fixture = JSON.parse(readFileSync(new URL('./stored-pool.fixture.json', import.meta.url), 'utf8'));
const { id: poolId, owner, body } = fixture.pools[0];
const key = 'signing';
let directory, db, fence, path;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'squad-'));
  fence = randomUUID();
  path = join(tmpdir(), artifactPrompt(fence).match(/oc-squad-[\da-f]+-proof\.png/)[0]);
  db = openOrchestrator(directory);
});
afterEach(() => {
  db.close();
  rmSync(path, { force: true });
  rmSync(directory, { recursive: true, force: true });
});

it.each([false, true])('accepts only the current worker and uses bytes from its own machine, remote=%s', remote => {
  const store = createPoolStore(directory);
  const runtime = createPoolRuntime({ dataDir: directory, changed() {}, machines: () => null, local: {} });
  const pool = JSON.parse(body);
  const task = pool.tasks.find(item => item.key === 'build');
  task.attempt.fence = fence;
  const route = { nodeId: 'worker', key: task.key, fence };
  if (remote) task.attempt.placed = { nodeId: route.nodeId, name: 'Other', directory: '/repo' };
  const report = { state: 'done', summary: 'Captured', artifacts: [file] };
  const send = (origin, token = fence) =>
    runtime.workerAction(task.attempt.sessionId, poolId, 'report.send', report, origin, token);
  try {
    store.transaction(save => save(pool));
    writeFileSync(path, remote ? 'unrelated local file' : Buffer.from(png, 'base64'));
    expect(() => send(undefined, 'stale')).toThrow(/active worker/);
    expect(() => send({ ...route, nodeId: 'other', captured: [png] })).toThrow(/active worker/);
    if (remote) {
      expect(() => send(undefined)).toThrow(/active worker/);
      expect(() => send(route)).toThrow();
    }
    expect(existsSync(path)).toBe(true);
    const origin = remote ? { ...route, captured: [png] } : undefined;
    expect(send(origin)).toMatchObject({ accepted: true });
    expect(existsSync(path)).toBe(remote);
    expect(() => send(origin)).toThrow(/already accepted/);
    const [meta] = runtime.details(owner, poolId, task.key).artifacts;
    expect(runtime.details(owner, poolId, task.key, undefined, meta.id).base64).toBe(png);
  } finally {
    store.close();
    runtime.shutdown();
  }
});

it('rejects a late attachment when the lead was deleted during the worker turn', () => {
  const pool = JSON.parse(body);
  const { attempt } = pool.tasks.find(item => item.key === 'build');
  const journal = createLeadJournal(directory, Error);
  const runtime = createPoolRuntime({ dataDir: directory, changed() {}, machines: () => null, local: {} });
  try {
    db.run('INSERT INTO pools VALUES(?,?,?,?,?)', [poolId, owner, 1, body, fixture.pools[0].summary]);
    journal.remove(owner);
    const send = () => runtime.workerAction(attempt.sessionId, poolId, 'report.send', {
      summary: 'Finished', artifacts: [{ kind: 'test', label: 'Output', text: 'late data' }],
    }, undefined, attempt.fence);
    expect(send).toThrow(/owner was deleted/);
    expect(db.get('SELECT count(*) AS n FROM pool_artifacts').n).toBe(0);
  } finally {
    journal.close();
    runtime.shutdown();
  }
});

it('upgrades a v8 squad and opens its earlier report after the original files and the connection are gone', async () => {
  expect(db.get('PRAGMA user_version').user_version).toBe(13);
  db.exec('DROP TABLE budget_projects; DROP TABLE budget_items; DROP TABLE budget_days; DROP TABLE budget_sessions; DROP TABLE landing_projects; DROP TABLE landing_records; DROP TABLE landing_copies; DROP TABLE landing_lease; DROP TABLE landing_limits; DROP TABLE board_marks; DROP TRIGGER pool_artifact_cleanup; DROP TABLE pool_artifacts; DROP TABLE pool_artifact_revocations; DROP TABLE area_maps; DROP TABLE area_map_sessions; PRAGMA user_version=8');
  for (const [table, rows] of Object.entries(fixture)) for (const row of rows) {
    const columns = Object.keys(row);
    db.run(`INSERT INTO ${table}(${columns}) VALUES(${columns.map(() => '?')})`, Object.values(row));
  }
  db.close();
  db = openOrchestrator(directory);
  expect(db.get('SELECT body FROM pools').body).toBe(body);
  expect(db.get('SELECT count(*) AS n FROM pool_artifacts').n).toBe(0);
  const inputs = [
    { ...file, kind: 'before', pair: 'toolbar' }, { ...file, kind: 'after', pair: 'toolbar' },
    { kind: 'test', label: 'Suite', text: 'passed' }, { kind: 'measurement', label: 'Latency', text: '12 ms' },
    { ...file, kind: 'file' },
  ];
  writeFileSync(path, Buffer.from(png, 'base64'));
  const captured = captureArtifacts(fence, inputs);
  rmSync(path);
  const pool = JSON.parse(body);
  const artifacts = db.transaction(() => {
    const saved = saveArtifacts(db, poolId, key, inputs, captured);
    pool.tasks[0].history = [{ attempt: 1, model: 'provider/approved', finishedAt: 1, report: { summary: 'Checked', artifacts: saved } }];
    db.run('UPDATE pools SET body=? WHERE id=?', [JSON.stringify(pool), poolId]);
    return saved;
  });
  const store = createPoolStore(directory);
  const journal = createLeadJournal(directory, Error);
  const { execute } = createLeadActions({
    getSession: async id => ({ id, metadata: id === 'ordinary' ? {} : { openchamber: { lead: { at: 1 } } } }),
    createError: (message, statusCode) => Object.assign(new Error(message), { statusCode }),
    readPool: store.details,
  });
  const request = { sessionId: owner, poolId, key, artifactId: artifacts[0].id };
  const open = (patch, caller = null) => execute('lead.poolDetails', { ...request, ...patch }, caller);
  try {
    db.close();
    db = openOrchestrator(directory);
    const details = store.details(owner, poolId, key);
    expect(details.history[0].report.artifacts).toEqual(artifacts);
    expect(JSON.stringify(details)).not.toContain(png);
    expect(await open({})).toEqual({ id: request.artifactId, name: file.name, mime: 'image/png', base64: png });
    expect(await open({ artifactId: artifacts[2].id })).toMatchObject({ mime: 'text/plain', base64: Buffer.from('passed').toString('base64') });
    expect(await open({ artifactId: artifacts[4].id })).toMatchObject({ mime: 'application/octet-stream' });
    await expect(open({}, owner)).rejects.toMatchObject({ statusCode: 403 });
    await expect(open({ sessionId: 'ordinary' })).rejects.toMatchObject({ statusCode: 409 });
    for (const patch of [{ key: 'build' }, { poolId: 'other' }, { sessionId: 'other' }, { artifactId: randomUUID() }]) {
      await expect(open(patch)).rejects.toMatchObject({ statusCode: 404 });
    }
    for (const patch of [{ key: undefined }, { artifactId: '../../x' }, { messages: true }]) {
      await expect(open(patch)).rejects.toMatchObject({ statusCode: 400 });
    }
    journal.remove(owner);
    await expect(open({})).rejects.toMatchObject({ statusCode: 404 });
    expect(db.get('SELECT count(*) AS n FROM pool_artifacts').n).toBe(0);
  } finally {
    store.close();
    journal.close();
  }
});

it('reads only regular files staged for this claim and never resolves a path from the wire', () => {
  const other = join(directory, 'other');
  writeFileSync(other, 'private');
  for (const name of [other, '../other', 'C:\\other', 'foo:bar', '/etc/passwd']) {
    expect(() => captureArtifacts(fence, [{ ...file, name }])).toThrow();
  }
  for (const link of [linkSync, symlinkSync]) {
    link(other, path);
    expect(() => captureArtifacts(fence, [file])).toThrow(/staged/);
    rmSync(path);
  }
  writeFileSync(path, Buffer.from(png, 'base64'));
  expect(() => captureArtifacts(randomUUID(), [file])).toThrow(/staged/);
  discardStagedArtifacts(randomUUID(), [file]);
  expect(captureArtifacts(fence, [file])).toEqual([png]);
  discardStagedArtifacts(fence, [file]);
  expect(existsSync(path)).toBe(false);
  for (const bytes of [undefined, [], ['invalid!'], [Buffer.from('<svg/>').toString('base64')]]) {
    expect(() => saveArtifacts(db, poolId, key, [file], bytes)).toThrow();
  }
  expect(() => db.transaction(() => {
    saveArtifacts(db, poolId, key, [file], [png]);
    throw new Error('Report rejected');
  })).toThrow('Report rejected');
  expect(db.get('SELECT count(*) AS n FROM pool_artifacts').n).toBe(0);
});

it('caps bytes on both machines, rolls back excess and keeps the approved download under the transport limit', () => {
  const input = { ...file, kind: 'file' };
  const MiB = 1024 * 1024;
  writeFileSync(path, Buffer.alloc(4 * MiB + 1));
  expect(() => captureArtifacts(fence, [input])).toThrow(/staged/);
  writeFileSync(path, Buffer.alloc(4 * MiB));
  const [base64] = captureArtifacts(fence, [input]);
  expect(() => captureArtifacts(fence, [input, input])).toThrow(/staged/);
  expect(() => saveArtifacts(db, poolId, key, [input, input], [base64, base64])).toThrow();
  const [meta] = saveArtifacts(db, poolId, key, [input], [base64]);
  const pool = JSON.parse(body);
  pool.tasks[0].artifacts = [meta];
  db.run('INSERT INTO pools VALUES(?,?,?,?,?)', [poolId, owner, 1, JSON.stringify(pool), '{}']);
  const result = readArtifact(db, owner, poolId, key, meta.id);
  expect(result.base64).toBe(base64);
  expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThan(8 * MiB - 1024);
  db.run('DELETE FROM pools WHERE id=?', [poolId]);
  expect(db.get('SELECT count(*) AS n FROM pool_artifacts').n).toBe(0);
});

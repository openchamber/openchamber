import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const api = await import(pathToFileURL(resolve(process.argv[2], 'lib/source-control/audit-storage.js')));
const root = await mkdtemp(join(tmpdir(), 'forge-audit-'));
const filePath = join(root, 'audit.json');
try {
  let time = 100;
  const store = api.createSourceControlAuditStore({ filePath, now: () => time, maxRecords: 3, terminalTtlMs: 200 });
  const plan = { id: 'item', initiator: 'user', executorKind: 'provider-api', runtime: { id: 'local', platform: 'linux' },
    repositoryId: 'repo', providerAccountId: 'account', transportReference: null,
    target: { kind: 'issue', operation: 'issue-update', projectId: 'project', number: 12 } };
  const git = { ...plan, id: 'aux', providerAccountId: null, executorKind: 'openchamber-server-git',
    target: { kind: 'git-network', operation: 'checkout-hydration', remotes: [],
      auxiliaries: [{ kind: 'lfs', endpointFingerprint: 'x'.repeat(43) }] } };
  const ref = { kind: 'auxiliary', entries: [{ ...git.target.auxiliaries[0], transport: { kind: 'anonymous' } }] };
  const first = await Promise.all([store.plan(plan), store.plan(plan)]);
  assert.deepEqual(first.map(row => row.status), ['planned', 'existing']);
  await assert.rejects(store.plan({ ...plan, repositoryId: 'other' }), { code: 'SOURCE_CONTROL_AUDIT_CONFLICT' });
  const out = [first, await store.start('item'), await store.start('item')];
  time++;
  const result = { state: 'succeeded', errorCode: null, steps: ['provider-request'] };
  out.push(await store.finish('item', result), await store.finish('item', result));
  await assert.rejects(store.finish('item', { ...result, state: 'failed' }), { code: 'SOURCE_CONTROL_AUDIT_CONFLICT' });
  await assert.rejects(store.plan({ ...git, transportReference: { ...ref, entries: [...ref.entries, ...ref.entries] } }),
    { code: 'INVALID_SOURCE_CONTROL_AUDIT' });
  out.push(await store.plan({ ...git, transportReference: ref }));
  const snapshot = JSON.parse(await readFile(filePath, 'utf8'));
  snapshot.records.item.target.operation = 'issue-future';
  snapshot.records.item.result.steps.push('future:done');
  await writeFile(filePath, JSON.stringify(snapshot));
  const warn = console.warn;
  const logs = [];
  try {
    console.warn = message => logs.push(message);
    out.push(await store.list(), await store.read('item'), logs);
  } finally { console.warn = warn; }
  assert.equal(logs.length, 1);
  time += 3600001;
  await store.plan({ ...plan, id: 'later' });
  assert.equal(await store.read('aux'), null);
  assert.equal(await store.read('item'), null);
  out.push(await store.finish('later', { ...result, state: 'outcome-unknown' }));
  console.log(JSON.stringify(out));
} finally {
  await rm(root, { force: true, recursive: true });
}

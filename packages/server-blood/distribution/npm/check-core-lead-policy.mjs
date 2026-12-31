import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';

const file = resolve(process.argv[2], 'build/server/lib/session-lead/lead-policy.js');
const api = await import(pathToFileURL(file));
const metadata = { openchamber: { lead: { at: 1 } } };
const lead = { metadata, permissions: [{ action: 'read', resource: '*', effect: 'allow' }] };
const child = { ...lead, parentID: 'parent' };
assert.equal(api.leadPermissions(child), lead.permissions);
assert.equal(api.leadPermissions(lead)[0], lead.permissions[0]);
assert.equal(api.leadPermissions(lead).length, 3);
assert.equal(api.leadDenied(child, 'opencode_session_create', []), false);
assert.equal(api.leadDenied(lead, 'opencode_api', ['POST /api/session/abc/fork']), true);
assert.equal(api.leadDenied(lead, 'opencode_api', ['GET /api/session']), false);
assert.equal(api.preserveControl({ openchamber: null }, metadata).openchamber, metadata.openchamber);
assert.deepEqual(api.preserveControl({ openchamber: {}, extra: true }), { extra: true });

const root = await mkdtemp(resolve(tmpdir(), 'lead-hook-'));
const client = resolve(root, 'client.mjs');
let worker;
try {
  await writeFile(client, `import { parentPort, workerData } from 'node:worker_threads';
    const hooks = new Map();
    const ctx = {
      permission: { hook: async (name, handler) => hooks.set(name, handler) },
      session: {
        hook: async (name, handler) => hooks.set(name, handler),
        get: async ({sessionID}) => ({ data: workerData[sessionID] }),
      },
    };
    async function setup() { ${api.LEAD_POLICY_HOOK} }
    await setup();
    const results = [];
    for (const sessionID of ['lead', 'child']) {
      for (const hook of ['context', 'compaction', 'generate']) {
        const draft = { sessionID, tools: { opencode_session_create: {}, opencode_session_fork: {}, read: {} } };
        await hooks.get(hook)(draft);
        results.push(Object.keys(draft.tools));
      }
    }
    for (const [sessionID, action, resource, body, guard] of [
      ['lead', 'opencode_session_create'], ['child', 'opencode_session_fork'],
      ['lead', 'opencode_api', 'POST /api/session/a/fork'],
      ['child', 'opencode_api', 'PATCH /api/session/lead', { metadata: {} }],
      ['child', 'opencode_api', 'PATCH /api/session/lead', { metadata: workerData.lead.metadata }],
      ['child', 'opencode_api', 'PATCH /api/session/lead', { metadata: {} }, true],
      ['child', 'opencode_api', 'POST /api/session', { parentID: 'lead' }],
    ]) {
      const event = { sessionID, action, resources: [resource], metadata: { input: { body: JSON.stringify(body) }, openchamberServerGuard: guard } };
      await hooks.get('evaluate')(event);
      results.push(event.message);
    }
    parentPort.postMessage(results);`);
  worker = new Worker(pathToFileURL(client), { workerData: { lead, child }, env: { HOME: root, TMPDIR: root }, execArgv: [] });
  const [results] = await once(worker, 'message');
  const all = ['opencode_session_create', 'opencode_session_fork', 'read'];
  assert.deepEqual(results, [['read'], ['read'], ['read'], all, all, all, api.leadRefusal, undefined,
    api.leadRefusal, api.metadataRefusal, undefined, undefined, api.metadataRefusal]);
  console.log(createHash('sha256').update(api.LEAD_POLICY_HOOK).digest('hex'));
} finally {
  await worker?.terminate();
  await rm(root, { force: true, recursive: true });
}

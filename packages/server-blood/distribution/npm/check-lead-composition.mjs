import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const { createSessionContext } = await import(pathToFileURL(resolve(process.argv[2], 'lib/session-lead/composition.js')));
const root = mkdtempSync(join(tmpdir(), 'lead-context-'));
const owner = { id: 'lead', created: 1, leadDirectory: root };
const entries = new Map([[owner.id, owner]]);
const trace = [];
const listeners = new Set();
const hub = { subscribeEvent(callback, options) {
  if (options?.remotes) listeners.add(callback);
  return () => listeners.delete(callback);
} };
const index = { get: id => entries.get(id), state: () => 'ready', whenReady: async () => true,
  leads: () => entries.values(), tree: () => entries.values(), onUsage: callback => trace.push(typeof callback) };
let change;
const context = createSessionContext({ dataDir: root, context: { isManagedOpenCode: () => true },
  index: () => ({ index, subscribe: callback => { change = callback; } }),
  quiet: { isQuiet: () => false }, readOverviewLocale: async () => 'en',
  readStoredSessionMetadata: async () => ({ openchamber: { lead: { at: 1 } } }),
  broadcast: event => trace.push(event.type), resolveSessionDirectory: async () => root,
  pools: () => ({ list: () => [], squads: () => ({ squads: [], closedTasks: 0, followUps: new Set() }), openStatuses: () => [] }),
  dispatchResults: () => ({ load: async () => {}, pending: () => [] }),
});
try {
  assert.equal(await context.sessionKnowledgeRuntime.isToolHost(root), true);
  assert.equal(context.sessionWarmingRuntime.isSessionWarm('lead', 100), false);
  assert.equal(await context.sessionLead.isLead('lead'), true);
  const unsubscribe = context.observeTeam(hub, (node, id) => { trace.push([node, id]); return null; }, () => [], async () => {});
  assert.equal(listeners.size, 1);
  change({ before: owner, after: { ...owner, title: 'Updated' } });
  for (const receive of listeners) receive({ nodeId: 'n', payload: {}, translated: () => [
    { type: 'session.created', properties: { sessionID: 'c', info: { parentID: 'p' } } },
    { type: 'message.updated', properties: { sessionID: 'ignored' } },
  ] });
  assert.deepEqual(trace.filter(Array.isArray), [['n', 'p'], ['n', 'c']]);
  assert.deepEqual(await context.sessionLead.remoteRuleRecipients('lead'), []);
  unsubscribe();
  assert.equal(listeners.size, 0);
  console.log(JSON.stringify({ trace, keys: Object.keys(context).sort() }));
} finally { context.sessionLead.stop(); await context.sessionWarmingRuntime.stop(); rmSync(root, { force: true, recursive: true }); }

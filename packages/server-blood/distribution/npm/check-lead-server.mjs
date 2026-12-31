import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const { createSessionLeadServer } = await import(pathToFileURL(resolve(process.argv[2], 'lib/session-lead/server.js')));
const root = mkdtempSync(join(tmpdir(), 'lead-server-'));
const id = 'lead';
const owner = { id, created: 2, leadDirectory: root, tokens: 10, cost: 0.1 };
const meta = { openchamber: { lead: { at: 1 } } };
const trace = [];
const routes = new Map();
const createError = (message, status) => Object.assign(new Error(message), { status });
const server = createSessionLeadServer({ dataDir: root, createError, readOverviewLocale: async () => 'en',
  indexed: key => key === id ? owner : { id: key, parentID: id }, ready: async () => false, complete: () => true,
  entries: () => [owner], hasLeads: () => true, isQuiet: () => false, readWaits: async () => [], readPoolStatus: () => [],
  listPools: () => [], readWatch: () => [], readRuns: async () => [], pendingRequests: () => ({}), executing: () => [],
  readSessionMetadata: async () => meta, resolveSessionDirectory: async () => root, readInstanceSettings: async () => ({}),
  readWorkflowSettings: async () => ({ agentWorkflowAutoApproveLeads: true }), broadcast: event => trace.push(event.type),
  readArchiveOverlay: () => ({}), buildOpenCodeUrl: () => { throw new Error('unexpected network access'); }, getOpenCodeAuthHeaders: () => ({}),
  quiet: { isQuiet: () => false }, listLeads: async () => [], isSessionWarm: () => false,
});
try {
  assert.equal(await server.isLead(id), true);
  assert.equal(await server.isLead('child'), false);
  assert.equal(await server.startsWorkflowWithoutApproval(id), true);
  assert.equal(server.actions.eligible(id), true);
  server.registerRoutes({ post(path, opts, handler) { routes.set(path.split('/').pop(), { opts, handler }); } }, { json: opts => opts }, req => req.allowed);
  const response = { sendStatus: status => status, json: body => body };
  assert.equal(routes.get('lead-review').handler({}, response), 401);
  assert.equal(routes.get('lead-review').handler({ allowed: true, body: {} }, response), 403);
  assert.deepEqual(await routes.get('lead-compaction').handler({ allowed: true, body: {} }, response), { summary: null });
  assert.equal(await server.readTeamRules(id), null);
  assert.deepEqual(await server.remoteRuleRecipients(id), []);
  const delegated = [{ parentSessionId: id, sessionId: 'remote', nodeId: 'node', title: 'R', closedAt: null }];
  server.observeDelegations(() => delegated, async () => {});
  const recipients = await server.remoteRuleRecipients(id);
  assert.deepEqual(recipients, [{ nodeId: 'node', sessionId: 'remote', owner: id }]);
  const report = { metadata: { sessionID: 'remote', status: 'done', origin: { id: 'node', name: 'Node' }, title: 'R' }, text: 'Status: done\nCompleted.' };
  server.recordReport(id, 'report', report);
  server.recordReport(id, 'report', report);
  const changes = trace.length;
  server.recordReport(id, 'unidentified', { metadata: { sessionID: 'older', status: 'done', origin: { name: 'Node' } }, text: 'Status: done\nOlder node.' });
  assert.equal(trace.length, changes + 1);
  const view = await server.actions.execute('lead.overview', { sessionId: id }, null);
  assert.equal(view.evidence.length, 2);
  assert.deepEqual(view.evidence.map(item => item.text).sort(), ['Completed.', 'Older node.']);
  const compact = await server.actions.execute('lead.overview', { sessionId: id, compact: true }, null);
  assert.deepEqual(compact.evidence, []);
  const detail = await server.actions.execute('lead.overview', { sessionId: id, directionId: 'missing' }, null);
  assert.deepEqual(detail, { direction: null });
  server.onStreamStatus({ type: 'disconnect' });
  console.log(JSON.stringify({ keys: Object.keys(server).sort(), routes: [...routes.keys()], recipients, trace, stats: view.stats, detail }));
} finally { server.stop(); rmSync(root, { force: true, recursive: true }); }

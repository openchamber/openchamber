import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/nodes/${name}.js`)));
  const { autoCandidates, draftChoice } = await load('auto');
  const { statusSchema, staleReport } = await load('live-status');
  const { createDraftChooser } = await load('draft-chooser');
  const { nodeKeyOf } = await load('paths');
  const nodes = ['aaaaaaaaaaaa', 'bbbbbbbbbbbb'].map(id => ({ id, name: id, auto: true }));
  const resources = { cpuLoad: 0.1, memoryAvailable: 32 * 2 ** 30, diskFree: 40 * 2 ** 30 };
  const status = statusSchema.parse({ serverId: 'desk', name: 'desk', version: 'v', platform: 'linux', v: 1,
    models: ['p/m'], running: 1, resources, capabilities: [], slots: { total: 1, busy: 1, free: 0 } });
  const liveOf = () => ({ status, projects: [{ identity: 'repo', directory: '/work' }],
    checkedAt: Date.now(), reach: 'online', route: 'direct' });
  const trace = [];
  const sources = {
    nodes: async () => nodes, local: async confirm => {
      trace.push(confirm);
      return { included: true, running: 0, resources: { ...resources, cpuLoad: 0.99 }, models: ['p/m'] };
    }, liveOf,
  };
  const query = { identity: 'repo', model: 'p/m', localName: 'here' };
  const ranking = await autoCandidates(sources, query);
  assert.equal(ranking.candidates[0].node, nodes[0]);
  assert.equal(ranking.candidates.at(-1).kind, 'local');
  assert(!staleReport(0, 30000));
  assert(staleReport(0, 30001));
  const first = await draftChoice(sources, '/test', query);
  assert.equal(first.directory, nodeKeyOf(nodes[0].id, '/work'));
  const chooser = createDraftChooser({ ...sources, host: {
    liveOf, known: sources.nodes, confirmDraft: async (node, signal) => {
      assert(!signal.aborted);
      trace.push(node.id);
      return node === nodes[0] ? { ...liveOf(), status: { ...status, resources: { ...resources, diskFree: 1 } } } : liveOf();
    },
  }, localName: () => 'here', identity: async () => 'repo', exists: async () => true,
  localProjects: async () => [{ directory: '/test', identity: 'repo' }] });
  const next = await chooser(first.directory, 'p/m', { id: nodes[0].id, directory: first.directory });
  assert.equal(next.target.nodeId, nodes[1].id);
  assert.deepEqual(trace.slice(-2), nodes.map(node => node.id));
  const stale = await autoCandidates({ ...sources, liveOf: () => ({ ...liveOf(), checkedAt: null }) }, query);
  assert.equal(stale.candidates.length, 1);
  return { ranking, first, next, stale, trace };
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)), await exercise(path => resolve(reference, path)));
console.log('Draft ranking, stale filtering and parallel confirmation with low disk fallback match');

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const names = {
  'dispatch-results/runtime': ['createDispatchResultsRuntime'], 'watch/server': ['createWatchServer'], 'pr-watch/runtime': ['createPrWatchRuntime'],
  'extension-waits/runtime': ['createExtensionWaitsRuntime'], 'workflows/agent-session': ['createWorkflowAgentSessions'],
  'workflows/services': ['createWorkflowServices'], 'pools/server': ['createPoolServer'], 'workflows/triggers/runtime': ['isWorkflowTriggerOwner'],
  'nodes/workflow-agents': ['machineAgentPort'], 'guests/catalog': ['listInstalledGuests'], 'guests/persist': ['extensionsPersistPath'],
  'guests/service': ['proxyGuestServiceRequest'], 'nodes/wiring': ['machineOutbox', 'readServerLabel'],
};
registerHooks({ load(url, context, next) {
  const found = Object.keys(names).find(name => url.endsWith(`/server/lib/${name}.js`));
  if (!found) return next(url, context);
  return { format: 'module', shortCircuit: true, source: names[found].map(name => `export const ${name} = globalThis.parts.${name};`).join('\n') };
} });
const log = [];
const record = (name, result) => (...args) => { log.push([name, ...args]); return result; };
const made = {};
let work = { independentWork: false, busy: false, completed: ['s'] };
let runs = [];
let team = { busy: false, jobs: 0 };
const results = {
  createWatchServer: { workChanged: record('workChanged'), started: record('started'), reports: { check: record('check'), acceptNote: record('note') } },
  createDispatchResultsRuntime: { dispatch: 1 }, createPrWatchRuntime: { pr: 1 }, createExtensionWaitsRuntime: { waits: 1 },
  createWorkflowAgentSessions: { postSynthetic: async (...args) => { log.push(['post', ...args]); } },
  createWorkflowServices: { list: async query => { log.push(['list', query]); return runs; },
    triggers: { receiveWake: record('wake', 'woken'), receiveCompletion: record('completion', 'completed') } },
  createPoolServer: { work: (...args) => { log.push(['work', ...args]); return work; }, recordLocalOutput: async (...args) => { log.push(['output', ...args]); return 'recorded'; } },
};
globalThis.parts = {
  ...Object.fromEntries(Object.entries(results).map(([name, result]) => [name, (...args) => { made[name] = args; return result; }])),
  isWorkflowTriggerOwner: id => id.startsWith('trigger'), machineAgentPort: { port: 1 }, listInstalledGuests: options => ({ guests: options }),
  extensionsPersistPath: dir => `${dir}/extensions`, proxyGuestServiceRequest() {}, machineOutbox() {}, readServerLabel() {},
};
process.env.OPENCHAMBER_SPACE_IDLE_STOP_FILE = '/stop';
const { createTeamServices } = await import(pathToFileURL(resolve(process.argv[2], 'build/server/team-services.js')));
const lead = { recordReport() {}, isLead: async id => id === 'lead', teamWorking: id => (log.push(['team', id]), team), watchWork: record('watchWork'), readRemoteTeam() {},
  alarmSources() {}, workflow: record('leadWorkflow'), startsWorkflowWithoutApproval: id => id === 'lead', poolChanged: record('poolChanged'), readTeamRules() {},
  actions: { eligible: id => id === 'lead' } };
const archive = { archiveState: id => `state:${id}`, isArchived: id => id === 'old' };
const options = { dataDir: '/data', sessionLead: lead, syncTeam() {}, client() {}, readSettings() {}, indexed() {}, archive: () => archive, waitsOnAnswer() {}, events: { hub: 1 },
  broadcast: record('broadcast'), agents: { buildOpenCodeUrl() {}, getOpenCodeAuthHeaders() {}, sharesFilesystem: () => true, extra: 1 },
  workflows: { fsPromises: {}, path: {}, isEnabled() {}, onQuestionChange() {}, onWorkChanged() {}, pushQuestion() {}, readSettings() {}, webhooks: {} } };
const services = createTeamServices(options);
assert.deepEqual(Object.entries({ createWatchServer: 'watchRuntime', createDispatchResultsRuntime: 'dispatchResultsRuntime', createPrWatchRuntime: 'prWatchRuntime',
  createExtensionWaitsRuntime: 'extensionWaitsRuntime', createWorkflowAgentSessions: 'workflowAgentSessions', createWorkflowServices: 'workflowRuntime',
  createPoolServer: 'poolRuntime' }).map(([name, key]) => services[key] === results[name]), Array(7).fill(true));
const known = new Map([...Object.entries(options), ...Object.entries(options.agents), ...Object.entries(options.workflows).map(([key, value]) => [`workflows.${key}`, value]),
  ...Object.entries(lead), ...Object.entries(services), ...Object.entries(globalThis.parts), ['eligible', lead.actions.eligible], ['reports', services.watchRuntime.reports],
  ['acceptNote', services.watchRuntime.reports.acceptNote], ['workChanged', services.watchRuntime.workChanged], ['archiveStore', archive]].filter(([, value]) => value instanceof Object).map(([key, value]) => [value, key]));
const show = value => known.has(value) ? `<${known.get(value)}>` : value instanceof Function ? 'callback' : Array.isArray(value) ? value.map(show)
  : value instanceof Object ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : 1).map(([key, item]) => [key, show(item)])) : value;
const wiring = Object.fromEntries(Object.entries(made).map(([name, args]) => [name, show(args)]));
if (!process.argv[2].includes('inventory-source')) assert.equal(wiring.createDispatchResultsRuntime[0].providerClient, '<client>');
delete wiring.createDispatchResultsRuntime[0].providerClient;
const outcome = [];
const [watch] = made.createWatchServer;
const [dispatch] = made.createDispatchResultsRuntime;
const [pr] = made.createPrWatchRuntime;
const [waits] = made.createExtensionWaitsRuntime;
const [flow] = made.createWorkflowServices;
for (const [nextTeam, nextWork, nextRuns] of [[null, work, []], [team, work, []], [{ busy: true, jobs: 0 }, work, []], [{ busy: false, jobs: 2 }, work, []],
  [team, { ...work, busy: true }, []], [team, { ...work, independentWork: true }, []], [team, work, [{ state: 'done' }, { state: 'waiting' }]], [team, work, [{ state: 'running' }]]]) {
  [team, work, runs] = [nextTeam, nextWork, nextRuns];
  outcome.push(await watch.readWork('lead', ['x']));
}
outcome.push(watch.archiveState('a'), watch.lead.known('lead'), dispatch.sharesFilesystem(), show(dispatch.ownWorkSources()), dispatch.isSessionArchived('old'));
for (const source of [pr, waits]) outcome.push(await source.readArchiveState('trigger-1'), await source.readArchiveState('a'), source.routeWake('w', 2));
outcome.push(waits.onComplete('o'), show(waits.listGuests()), await made.createWorkflowAgentSessions[0].recordOutput('r', 's', 'j', 5));
outcome.push(flow.startsWithoutApproval('lead'), flow.startsWithoutApproval('x'));
for (const [owner, source] of [['lead', 'openchamber-workflow'], ['x', 'openchamber-workflow'], ['lead', 'other']]) await flow.postSynthetic(owner, { metadata: { source } });
for (const run of [{ state: 'running', parentSessionId: 'lead' }, { state: 'waiting', parentSessionId: 'lead' }, { state: 'done', parentSessionId: 'lead' }, { state: 'done', parentSessionId: 'x' }, { state: 'done' }]) {
  flow.broadcast({ type: 'openchamber:workflow-run', properties: { run } }, 'identity');
}
flow.broadcast({ type: 'other' });
const changed = made.createPoolServer[5];
changed('lead', { running: 1 });
changed('lead', { running: 0 });
changed('x', { running: 1 });
console.log(JSON.stringify({ wiring: Object.entries(wiring), outcome, log: log.map(show), length: [createTeamServices.length] }));

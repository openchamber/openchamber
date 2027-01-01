// A chat that waits on a pull request: what it is told, when, and what the list of waits says.
import { account, repository, scene, signedIn, url, type Json, type Scene, type Step, type World } from '../scm/build.ts';
import { labApi, labWorld, mr } from './scm-gitlab.ts';
import { graphql, summary, world } from './scm-github.ts';

const out: Scene[] = [];
const run = process.env.RUN ?? (Math.floor(Date.now() / 1000) % 1e7).toString(36);
const location = { directory: '/p/project' };
// Each scene has a pull request of its own: the server keeps what it knows of one for hours.
const at = (number: number) => `https://github.com/acme/widget/pull/${number}`;
const contexts = (...states: string[]) => ({ nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: states.map((state, i) => ({ __typename: 'StatusContext', context: `ci-${i}`, state, targetUrl: null, description: null, createdAt: '2026-01-01T00:00:00Z' })) } } } }] });
const seen = (number: number) => ({ gone = null, ...more }: Record<string, Json>) => { const a0 = { pullRequest: { ...summary, number, url: at(number), commits: contexts('PENDING'), ...more }, queueRemoval: { timelineItems: { nodes: gone ? [gone] : [] } } }; return graphql({ 'a0:': { data: { a0 } }, 'a0 ': { data: { a0 } } })[`POST https://api.github.com/graphql`] as Json; };
let n = 8200;
const add = (name: string, states: Record<string, Json>[], steps: (id: string) => Step[], more: { world?: World; out?: boolean; files?: NonNullable<Scene['files']> } = {}) => {
  const id = `ses_${run}w${n += 1}`, one = account('github', n);
  const ev = (type: string, data: Record<string, Json>): Json => ({ id: `evt_${run}_${n}_${type}`, type, created: Date.now(), location, data });
  const row = { data: { id, title: 'Tidy the shed', agent: 'build', model: { id: 'm', providerID: 'p' }, location, time: { created: 1, updated: 2, idle: 3 }, cost: 0, tokens: {} } };
  const graph = states.length > 0 ? { 'POST https://api.github.com/graphql': states.map(seen(n)) } : {};
  const scn = scene(`pull request watch: ${name}`, [...steps(id), { target: `/api/pr-watch/sessions/${id}`, method: 'DELETE' }, { target: '', events: [ev('session.deleted', { sessionID: id })], settle: 300 }],
    { world: { ...world, ...graph, ...more.world } as World, mine: id, skip: 'tracked-items|lock\\.guard|^GET /api/session/', files: { 'data/pr-watch.json': null, ...repository({ origin: url('github') }), ...(more.out ? {} : signedIn([['github', one]])), ...more.files } });
  out.push({ ...scn, core: { [`GET /api/session/${id}`]: { json: row }, [`GET /api/session/${id}/message`]: { json: { data: [], cursor: {} } }, 'GET /api/session/active': { json: { data: {} } }, [`POST /api/session/${id}/prompt`]: { json: { data: {} } }, 'GET /api/experimental/job': { json: { data: [] } } } });
};
const control = (id: string, action: string, input: Record<string, Json>, settle = 0): Step => ({ method: 'POST', target: '/api/openchamber/agent-tool', auth: 'none', headers: { authorization: 'Bearer {{agentToken}}' },
  body: { tool: 'openchamber', input: { action, ...input }, sessionID: id, messageID: 'msg_1', callID: 'call_1', contextDirectory: '/p/project' }, settle });
const list: Step = { target: '/api/pr-watch' };
const watch = (id: string, more: Record<string, Json> = {}, settle = 4000) => control(id, 'wait.start', { source: 'pr', args: { url: at(Number(id.slice(-4))), ...more } }, settle);
add('nothing happens', [{}], (id) => [watch(id, {}, 1500), list, control(id, 'wait.list', {}), control(id, 'wait.stop', { waitId: at(8201) }), list]);
add('asked twice and stopped by its address', [{}], (id) => [watch(id, {}, 800), watch(id, {}, 800), list, { method: 'DELETE', target: `/api/pr-watch/sessions/${id}?url=${encodeURIComponent(at(8202))}` }, { method: 'DELETE', target: `/api/pr-watch/sessions/${id}?url=nonsense` }, list]);
for (const [name, next] of Object.entries<Record<string, Json>>({ merged: { state: 'MERGED' }, closed: { state: 'CLOSED' }, 'checks failed': { commits: contexts('FAILURE', 'SUCCESS') }, 'checks passed': { commits: contexts('SUCCESS') },
  'a comment': { comments: { totalCount: 5 } }, 'a review': { reviews: { totalCount: 4 } }, 'a conflict': { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' }, 'falls behind': { mergeStateStatus: 'BEHIND' } }))
  // A pull request with running checks is read again after 30 seconds.
  add(name, [{}, next], (id) => [watch(id, {}, 34_000), list]);
const left = (id: string, reason: Json = 'FAILED_CHECKS', createdAt = '2099-01-01T00:00:00Z') => ({ gone: { id, createdAt, reason } });
add('left the queue', [{ isInMergeQueue: true }, left('R_1')], (id) => [watch(id, {}, 34_000), list]);
add('left the queue before', [left('R_2', null, '2020-01-01T00:00:00Z'), left('R_2', null, '2020-01-01T00:00:00Z')], (id) => [watch(id, {}, 34_000), list]);
// The same for a merge request of GitLab.
const lab = (number: number) => `https://gitlab.com/acme/widget/-/merge_requests/${number}`;
const labWatch = (id: string, settle = 4000) => control(id, 'wait.start', { source: 'pr', args: { url: lab(Number(id.slice(-4))) } }, settle);
const request = (more: Record<string, Json>): Record<string, Json> => mr(n, { web_url: lab(n), detailed_merge_status: 'mergeable', has_conflicts: false, user_notes_count: 1, head_pipeline: { id: 1, status: 'running' }, ...more });
for (const [name, next] of Object.entries<Record<string, Json>>({ 'nothing happens': {}, merged: { state: 'merged' }, closed: { state: 'closed' }, 'checks failed': { head_pipeline: { id: 1, status: 'failed' } }, 'checks passed': { head_pipeline: { id: 1, status: 'success' } },
  'a comment': { user_notes_count: 3 }, 'a conflict': { has_conflicts: true, detailed_merge_status: 'conflict' } })) {
  const one = account('gitlab', n + 1);
  add(`GitLab, ${name}`, [], (id) => [labWatch(id, 34_000), list], { world: labWorld, files: { ...repository({ origin: url('gitlab') }), ...signedIn([['gitlab', one]]) } });
  const last = out[out.length - 1]!, states = [request({}), request(next)];
  last.world = { ...last.world, [`GET ${labApi}/projects/acme%2Fwidget/merge_requests/${n}`]: states.map((json) => ({ json })) as never };
}
add('GitLab, already merged', [], (id) => [labWatch(id, 0), list], { world: labWorld, files: { ...repository({ origin: url('gitlab') }), ...signedIn([['gitlab', account('gitlab', n + 1)]]) } });
out[out.length - 1]!.world = { ...out[out.length - 1]!.world, [`GET ${labApi}/projects/acme%2Fwidget/merge_requests/${n}`]: { json: request({ state: 'merged' }) } };
add('GitLab, signed out', [], (id) => [labWatch(id, 0), list], { out: true });
add('already merged', [{ state: 'MERGED' }], (id) => [watch(id, {}, 0), list]);
add('bad addresses', [{}], (id) => [watch(id, { url: 'nonsense' }, 0), watch(id, { url: 'https://github.com/acme/widget/issues/3' }, 0), control(id, 'wait.start', { source: 'pr', args: {} }), control(id, 'wait.start', { source: 'pr', args: { url: at(3), more: 1 } }), control('', 'wait.start', { source: 'pr', args: { url: at(3) } }), control(id, 'wait.stop', { waitId: 'x' }), control(id, 'pr.watch', { url: at(3) })]);
add('signed out', [{}], (id) => [watch(id, {}, 0), list], { out: true });
add('the service is silent', [], (id) => [watch(id, {}, 500), list], { world: { 'POST https://api.github.com/graphql': { status: 502, text: 'no' } } });
add('no such pull request', [], (id) => [watch(id, {}, 0), list], { world: graphql({ 'a0:': { data: { a0: { pullRequest: null } } }, 'a0 ': { data: { a0: { pullRequest: null } } } }) });
export default out;

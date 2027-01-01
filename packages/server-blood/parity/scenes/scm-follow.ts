// Pull requests somebody asked GitHub to merge later: the list in the profile, what OpenChamber asks
// about them and the notices a person gets.
import { account, look, ok, repository, scene, signedIn, url, write, type Json, type Scene, type Step, type World } from '../scm/build.ts';
import { at, done, graphql, head, summary, waiting, world } from './scm-github.ts';

const out: Scene[] = [];
let n = 7900;
const queued: World = { [`PUT ${at}/pulls/3/merge-async`]: ok({ status: 'enqueued' }) };
// The states of a pull request, as one question asks about several of them.
const state = (more: Record<string, Json>): Record<string, Json> => { const a0 = { pullRequest: { ...summary, ...more }, queueRemoval: { timelineItems: { nodes: [] } } }; return { 'a0:': { data: { a0 } }, 'a0 ': { data: { a0 } }, 'fragment PrSummary': { data: { a0 } } }; };
const failing = { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: [{ __typename: 'StatusContext', context: 'ci', state: 'FAILURE', targetUrl: null, description: null, createdAt: '2026-01-01T00:00:00Z' }] } } } }] };
const fine = { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: [{ __typename: 'StatusContext', context: 'ci', state: 'SUCCESS', targetUrl: null, description: null, createdAt: '2026-01-01T00:00:00Z' }] } } } }] };
const auto = { autoMergeRequest: { enabledAt: '2026-01-01T00:00:00Z', mergeMethod: 'SQUASH' } };
// Changed the way a person does: the old server keeps settings in memory and does not see the file replaced.
const set = (more: Record<string, Json> = {}): Step => ({ method: 'PUT', target: '/api/config/settings', body: { nativeNotificationsEnabled: true, notificationMode: 'always', notifyOnPullRequests: true, locale: 'en', ...more } });
const add = (name: string, states: Record<string, Json>, more: { world?: World; settings?: Record<string, Json>; steps?: (ask: (input?: Record<string, Json>, step?: Partial<Step>) => Step) => Step[] } = {}) => {
  const one = account('github', n += 1);
  let turn = 0;
  const ask = (input: Record<string, Json> = {}, step: Partial<Step> = {}) => write('github', one, '/pr/merge', `follow-${n}-${turn += 1}`, { number: 3, headSha: head }, { method: 'squash', ...input }, {}, { settle: 4000, ...step });
  const said = { ...world, ...done, ...queued, ...graphql(state(states)), ...more.world };
  // The old server keeps what it follows in memory, so every scene ends with nothing followed.
  const gone: World = { ...world, ...done, ...graphql(state({ state: 'MERGED' })), [`PUT ${at}/pulls/3/merge-async`]: ok({ status: 'merged' }) };
  const end = /^(MERGED|CLOSED)$/.test(String(states.state));
  out.push(scene(`github merge later: ${name}`, [set(more.settings), look, ...(more.steps?.(ask) ?? [ask()]), ...(end ? [] : [ask({}, { world: gone })])], { listen: true, world: said, skip: 'preferences|settings|tracked-items|lock\\.guard',
    files: { ...repository({ origin: url('github') }), ...signedIn([['github', one]]) } }));
};
add('merged', { state: 'MERGED' });
add('closed', { state: 'CLOSED' });
add('left the queue', { commits: fine });
add('in the queue', { isInMergeQueue: true, commits: fine });
add('checks failed in the queue', { isInMergeQueue: true, commits: failing });
add('checks failed and left the queue', { commits: failing });
add('merged on its own', { state: 'MERGED' }, { world: { [`PUT ${at}/pulls/3/merge-async`]: { status: 404, json: { message: 'Not Found' } }, ...graphql({ ...state({ state: 'MERGED' }), 'mergeQueue(branch:': waiting(auto) }) } });
for (const [name, settings] of Object.entries<Record<string, Json>>({ 'notices off': { notifyOnPullRequests: false }, 'only when hidden': { notificationMode: 'hidden-only' }, 'in Ukrainian': { locale: 'uk' }, 'in Japanese': { locale: 'ja' }, 'no pop-ups': { nativeNotificationsEnabled: false } }))
  add(`merged, ${name}`, { state: 'MERGED' }, { settings });
add('asked twice', { isInMergeQueue: true, commits: fine }, { steps: (ask) => [ask(), ask()] });
add('merged at once', { state: 'MERGED' }, { world: { [`PUT ${at}/pulls/3/merge-async`]: ok({ status: 'merged' }) } });
add('merged at once while it waited', { isInMergeQueue: true, commits: fine }, { steps: (ask) => [ask(), ask({}, { world: { ...world, ...done, ...graphql(state({ state: 'MERGED' })) } })] });
add('refused', { commits: fine }, { world: { [`PUT ${at}/pulls/3/merge-async`]: { status: 405, json: { message: 'Not allowed' } } } });
add('states do not come', {}, { world: graphql({ 'a0:': { errors: [{ message: 'Broken' }] }, 'a0 ': { errors: [{ message: 'Broken' }] }, 'fragment PrSummary': { errors: [{ message: 'Broken' }] } }) });
export default out;

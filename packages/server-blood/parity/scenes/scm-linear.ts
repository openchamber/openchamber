// Linear: its own routes, the same account as a tracker, and the pull request watch.
import { ok, scene, type Answer, type Json, type Scene, type Step, type World } from '../scm/build.ts';

const api = 'POST https://api.linear.app/graphql', token = 'POST https://api.linear.app/oauth/token', revoke = 'POST https://api.linear.app/oauth/revoke', broker = 'POST https://api.openchamber.dev/v1/oauth/linear';
const soon = Date.parse('2099-01-01T00:00:00Z');
const row = (n: number, more: Record<string, Json> = {}): Record<string, Json> => ({ accessToken: `invented-linear-${n}`, refreshToken: `invented-refresh-${n}`, tokenType: 'Bearer', expiresAt: soon, scope: 'read,write,comments:create', createdAt: 1700000000000, authorizedAt: 1700000001000,
  user: { id: `u-${n}`, name: `Worker ${n}`, displayName: `worker${n}`, email: `w${n}@example.com`, avatarUrl: null }, organization: { id: `org-${n}`, name: `Org ${n}`, urlKey: `org${n}` }, current: true, workspaceId: `org-${n}`, ...more });
const files = (rows: Json[], more: NonNullable<Scene['files']> = {}) => ({ 'data/linear-session-status.json': null, 'data/linear-auth.json': { workspaces: rows }, ...more });

const person = { name: 'Ann Lee', displayName: 'ann', avatarUrl: 'https://example.com/ann.png' };
const team = { id: 't-1', key: 'ENG', name: 'Engineering' };
const near = (n: number, more: Record<string, Json> = {}): Record<string, Json> => ({ id: `i-${n}`, identifier: `ENG-${n}`, title: `Issue ${n}`, url: `https://linear.app/org/issue/ENG-${n}`, priority: 2, updatedAt: '2026-01-02T00:00:00.000Z', state: { id: 's-1', name: 'In Progress', type: 'started' }, assignee: person, team, ...more });
const issue = (n: number, more: Record<string, Json> = {}) => near(n, { labels: { nodes: [{ id: 'l-1', name: 'Bug', color: '#EB5757' }, { id: 'l-2', name: 'Odd', color: 'red' }, { id: '', name: 'none' }, null] }, parent: near(1), children: { nodes: [{ state: { type: 'completed' } }, { state: { type: 'duplicate' } }, { state: { type: 'started' } }], pageInfo: { hasNextPage: true } }, ...more });
const full = (n: number, more: Record<string, Json> = {}) => issue(n, { description: '# Words', comments: { nodes: [{ id: 'c-1', body: 'Hi', createdAt: '2026-01-03T00:00:00Z', user: person }, { id: 'c-2', body: null, user: null }, { body: 'x' }] },
  subIssues: { nodes: [near(9, { subIssueSortOrder: 2 }), near(8, { subIssueSortOrder: -1.5, state: null, assignee: null, team: null, priority: 7 }), { id: 'bad' }], pageInfo: { hasNextPage: false } }, ...more });
const page = (more: Record<string, Json> = {}) => ({ hasNextPage: true, endCursor: 'next', ...more });
const cases = (more: Record<string, Answer> = {}): Answer => {
  const all: Record<string, Answer> = {
    'viewer {': ok({ data: { viewer: { id: 'u-1', name: 'Worker 1', displayName: 'worker1', email: 'w1@example.com', avatarUrl: 'https://example.com/w.png' }, organization: { id: 'org-1', name: 'Org one', urlKey: 'org1' } } }),
    'ListLinearIssues(': ok({ data: { issues: { nodes: [issue(5), issue(6, { parent: null, children: { nodes: [] }, labels: [{ id: 'l-3', name: 'Flat', color: '00ff00' }], priority: 0 }), near(7, { title: '' }), null], pageInfo: page() } } }),
    'SearchLinearIssues(': ok({ data: { searchIssues: { nodes: [issue(5)], pageInfo: page({ hasNextPage: false, endCursor: null }) } } }),
    'GetLinearIssue(': ok({ data: { issue: full(5) } }),
    'TeamWorkflowStates(': ok({ data: { team: { states: { nodes: [{ id: 'b', name: 'Backlog', type: 'backlog', position: 1 }, { id: 'd', name: 'Done', type: 'completed', position: 3 }, { id: 'z', name: 'zeta', type: 'started', position: 2 }, { id: 'a', name: 'Alpha', type: 'started', position: 2 }, { id: 'é', name: 'émile', type: 'started', position: 2 }, { id: 'o', name: 'Odd', type: 'duplicate' }, { id: 't', name: 'Triage', type: 'triage', position: 0.5 }, { name: 'none' }] } } } }),
    'IssueUpdate(': ok({ data: { issueUpdate: { success: true, issue: full(5, { state: { id: 's-2', name: 'Done', type: 'completed' } }) } } }),
    'CommentCreate(': ok({ data: { commentCreate: { success: true, comment: { id: 'comment-1' } } } }),
    'ListLinearTeams(': ok({ data: { teams: { nodes: [team, { id: 't-2', key: 'OPS', name: 'Operations' }, { id: 'x' }], pageInfo: { hasNextPage: false } } } }),
    ...more };
  return { cases: Object.entries(all).map(([has, answer]) => ({ has, ...answer })) };
};
const well: World = { [api]: cases(), [revoke]: { text: '' }, [token]: ok({ access_token: 'invented-new', refresh_token: 'invented-next', expires_in: 3600, token_type: 'Bearer', scope: ['read', 'write'] }),
  [`${broker}/start`]: ok({ redirectUri: 'https://api.openchamber.dev/v1/oauth/linear/callback' }), [`${broker}/poll`]: { status: 202, json: {} }, [`${broker}/complete`]: ok({}) };
const get = (path: string): Step => ({ target: path });
const send = (method: string, path: string, body?: Json): Step => ({ method, target: path, ...(body === undefined ? {} : { body }) });
const L = '/api/linear', T = '/api/tracker/linear';
const both = (path: string, generic = path) => [get(`${L}${path}`), get(`${T}${generic}`)];
const out: Scene[] = [];
// Every scene has its own workspace: an answer one scene left in a cache must not reach the next.
let n = 10;
const add = (name: string, steps: Step[], more: { rows?: Json[]; world?: World; files?: NonNullable<Scene['files']> } = {}) => {
  out.push(scene(`linear: ${name}`, steps, { world: more.world ?? well, files: files(more.rows ?? [row(1)], more.files) }));
};
const fresh = () => send('POST', `${L}/read-cache/refresh`);

add('providers', [get('/api/tracker/providers'), get('/api/tracker/providers?patterns=full'), get('/api/tracker/none/items/list'), get('/api/tracker'), send('POST', '/api/tracker/linear/nothing', {}), get('/api/tracker/Linear/items/list'), get('/api/linear/nothing')]);
add('nobody signed in', [...both('/auth/status'), ...both('/issues/list', '/items/list'), ...both('/issues/get?id=ENG-5', '/items/get?id=ENG-5'), ...both('/issues/states?teamId=t-1', '/states?containerId=t-1'), ...both('/mapping'), ...both('/preferences'), send('DELETE', `${L}/auth`), send('DELETE', `${T}/auth`),
  send('PUT', `${L}/mapping`, { defaultProjectPath: '/p' }), send('PUT', `${T}/mapping`, { defaultProjectPath: '/p' }), send('POST', `${L}/issues/update`, { id: 'ENG-5', stateId: 's' }), send('POST', `${T}/items/update`, { id: 'ENG-5', stateId: 's' }), send('POST', `${L}/session-status`, { kind: 'started', sessionId: 'ses_1', issueIdentifier: 'ENG-5' }), send('POST', `${T}/session-status`, { kind: 'started', sessionId: 'ses_1' }), send('POST', `${L}/auth/activate`, { organizationId: 'org-1' }), send('POST', `${T}/auth/activate`, { accountId: 'org-1' })], { rows: [], files: { 'data/linear-auth.json': null } });
add('status', [fresh(), ...both('/auth/status')]);
add('status of several', [fresh(), ...both('/auth/status'), send('POST', `${L}/auth/activate`, { organizationId: 'org-2' }), get(`${L}/auth/status`), send('POST', `${T}/auth/activate`, { accountId: 'org-1' }), send('POST', `${L}/auth/activate`, { organizationId: 'nope' }), send('POST', `${T}/auth/activate`, { accountId: 'nope' }), send('POST', `${L}/auth/activate`, {}), send('POST', `${T}/auth/activate`, {}), send('DELETE', `${L}/auth`), send('DELETE', `${T}/auth`), get(`${L}/auth/status`)],
  { rows: [row(1), row(2, { current: false }), row(3, { refreshToken: null, current: true, organization: null, workspaceId: undefined as never })] });
add('an old account file', [fresh(), get(`${L}/auth/status`)], { files: { 'data/linear-auth.json': { accessToken: 'invented-old', refreshToken: 'r', expiresAt: soon, user: { id: 'u-9', name: 'Old' } } } });
add('a broken account file', [fresh(), get(`${L}/auth/status`), get(`${T}/auth/status`), get(`${L}/issues/list`)], { files: { 'data/linear-auth.json': { raw: 1 } } });
const views = [`${L}/issues/list`, `${T}/items/list`, `${L}/issues/get?id=eng-5`, `${T}/items/get?id=eng-5`, `${L}/issues/states?teamId=t-1`, `${T}/states?containerId=t-1`, `${L}/mapping`, `${T}/mapping`];
add('reads', [fresh(), ...views.map(get)]);
add('reads twice', [fresh(), ...views.slice(0, 4).flatMap((path) => [get(path), get(path)]), send('POST', `${L}/read-cache/refresh?scope=item`), send('POST', `${L}/read-cache/refresh?scope=item&identifier=ENG-5`), ...views.slice(0, 4).map(get), send('POST', `${T}/read-cache/refresh?scope=lists`), ...views.slice(0, 4).map(get), send('PUT', `${L}/preferences`, { sessionComments: false }), ...views.slice(0, 2).map(get)]);
add('reads at once', [fresh(), { target: '', together: views.slice(0, 6).map(get) }]);
add('filters', [fresh(), ...['open', 'all', 'backlog', 'todo', 'started', 'inReview', 'completed', 'canceled', 'duplicate', 'odd'].map((status) => get(`${L}/issues/list?status=${status}&assignee=me&priority=high&teamId=t-1&cursor=abc`)),
  ...['open', 'all', 'backlog', 'todo', 'in-progress', 'inReview', 'done', 'canceled', 'duplicate', 'started'].map((state) => get(`${T}/items/list?state=${state}&people=created&priority=none&containerId=t-1&cursor=abc`)), get(`${T}/items/list?people=odd`), get(`${T}/items/list?priority=odd`), get(`${T}/items/list?savedFilter=x`), get(`${L}/issues/list?assignee=odd&priority=odd`), get(`${L}/issues/list?assignee=created&priority=none`)]);
add('search', [fresh(), ...['words here', 'ENG-5', 'eng-5', 'https://linear.app/org/issue/eng-5/some-title', '0123ABCD-0123-4567-89ab-0123456789ab', ' spaces ', 'ENG-', '5'].flatMap((text) => [get(`${L}/issues/list?query=${encodeURIComponent(text)}`), get(`${T}/items/list?query=${encodeURIComponent(text)}`)]), get(`${L}/issues/get`), get(`${T}/items/get`), get(`${L}/issues/states`), get(`${T}/states`), get(`${L}/issues/get?id=plain`), get(`${T}/comments`), get(`${T}/filters`)]);
add('update', [fresh(), send('POST', `${L}/issues/update`, { id: 'ENG-5', stateId: 's-2' }), send('POST', `${T}/items/update`, { id: 'i-5', stateId: 's-2' }), send('POST', `${L}/issues/update`, { id: 'ENG-5' }), send('POST', `${T}/items/update`, { stateId: 's' }), send('POST', `${T}/comments`, { identifier: 'ENG-5', body: 'Hi' }), { method: 'POST', target: `${L}/issues/update`, raw: '{', headers: { 'content-type': 'application/json' } }, { method: 'POST', target: `${T}/items/update`, raw: '{', headers: { 'content-type': 'application/json' } }, { method: 'POST', target: `${L}/issues/update`, raw: '"x"', headers: { 'content-type': 'application/json' } }, send('POST', `${L}/issues/update`, { id: 'x'.repeat(17000), stateId: 's' })]);
add('mapping', [fresh(), send('PUT', `${L}/mapping`, { defaultProjectPath: ' /p/one ', teamProjectPaths: { 't-1': '/p/two', 't-2': '', ' t-3 ': ' /p/three ', 't-4': 5 } }), get(`${L}/mapping`), send('PUT', `${T}/mapping`, { defaultProjectPath: null, containerProjectPaths: { 't-2': '/p/four' } }), get(`${T}/mapping`), send('PUT', `${L}/mapping`, []), send('PUT', `${T}/mapping`, []), send('PUT', `${T}/mapping`, { containerProjectPaths: 'x' }), send('PUT', `${T}/mapping`, { containerProjectPaths: { ['x'.repeat(300)]: '/p' } })]);
add('a broken mapping file', [fresh(), get(`${L}/mapping`), get(`${T}/mapping`), send('PUT', `${L}/mapping`, {}), send('PUT', `${T}/mapping`, {})], { files: { 'data/linear-mapping.json': [1] } });
add('an old mapping file', [fresh(), get(`${L}/mapping`), send('PUT', `${L}/mapping`, { teamProjectPaths: { 't-2': '/p/x' } })], { files: { 'data/linear-mapping.json': { defaultProjectPath: '/p/old', teamProjectPaths: { 't-1': '/p/kept' } } } });
add('preferences', [...both('/preferences'), send('PUT', `${L}/preferences`, { sessionComments: true }), ...both('/preferences'), send('PUT', `${T}/preferences`, { sessionComments: false }), send('PUT', `${L}/preferences`, { sessionComments: 'yes' }), send('PUT', `${T}/preferences`, {})]);
const on = send('PUT', `${L}/preferences`, { sessionComments: true }), off = send('PUT', `${L}/preferences`, { sessionComments: false });
const origin = 'https://chat.example.com';
add('session comments', [on, send('POST', `${L}/session-status`, { kind: 'completed', sessionId: 'ses_a', issueIdentifier: 'ENG-5' }), send('POST', `${L}/session-status`, { kind: 'started', sessionId: 'ses_a' }), send('POST', `${L}/session-status`, { kind: 'started', sessionId: 'ses_a', issueIdentifier: 'ENG-5' }), send('POST', `${L}/session-status`, { kind: 'started', sessionId: 'ses_a', issueIdentifier: 'ENG-5', sessionOrigin: 'http://192.168.1.4:3000' }),
  send('POST', `${L}/session-status`, { kind: 'started', sessionId: 'ses_a', issueIdentifier: 'ENG-5', sessionOrigin: origin }), send('POST', `${L}/session-status`, { kind: 'started', sessionId: 'ses_a', issueIdentifier: 'ENG-5', sessionOrigin: origin }), send('POST', `${T}/session-status`, { kind: 'completed', sessionId: 'ses_a' }), send('POST', `${T}/session-status`, { kind: 'failure', sessionId: 'ses_a', sessionOrigin: 'https://other.example.com' }),
  send('POST', `${T}/session-status`, { kind: 'started', sessionId: 'ses_b', identifier: 'ENG-6', sessionOrigin: origin }), send('POST', `${L}/session-status`, { kind: 'odd', sessionId: 'ses_a' }), send('POST', `${T}/session-status`, { kind: 'odd', sessionId: 'ses_a' }), send('POST', `${T}/session-status`, { kind: 'started' }), off, send('POST', `${L}/session-status`, { kind: 'started', sessionId: 'ses_c', issueIdentifier: 'ENG-5', sessionOrigin: origin })]);
add('session comments with a broken file', [on, send('POST', `${L}/session-status`, { kind: 'started', sessionId: 'ses_a', issueIdentifier: 'ENG-5', sessionOrigin: origin }), send('POST', `${T}/session-status`, { kind: 'started', sessionId: 'ses_a', identifier: 'ENG-5', sessionOrigin: origin }), off], { files: { 'data/linear-session-status.json': [1] } });
add('session comments at once', [on, { target: '', together: [1, 2].map(() => send('POST', `${L}/session-status`, { kind: 'started', sessionId: 'ses_d', issueIdentifier: 'ENG-5', sessionOrigin: origin })) }, off]);
add('session comments, nothing there', [on, send('POST', `${L}/session-status`, { kind: 'started', sessionId: 'ses_a', issueIdentifier: 'ENG-5', sessionOrigin: origin }), off], { world: { ...well, [api]: cases({ 'GetLinearIssue(': ok({ data: { issue: null } }) }) } });

const gone = row(1, { expiresAt: 1700000000000 });
for (const [name, answer] of Object.entries<Answer>({ 'goes well': well[token] as Answer, 'without scope and refresh': ok({ access_token: 'invented-new' }), '400': { status: 400, json: { error: 'invalid_grant' } }, '401': { status: 401, json: {} }, '500': { status: 500, json: { error: 'server_error', error_description: 'Try later' } }, '500 without words': { status: 500, text: 'x' }, 'an error in 200': ok({ error: 'invalid_grant' }), 'an empty object': ok({}), 'no JSON': { text: 'x' }, 'no answer': { drop: true } }))
  add(`refresh: ${name}`, [get(`${L}/issues/states?teamId=t-1`), get(`${T}/states?containerId=t-1`), get(`${L}/auth/status`)], { rows: [gone, row(2, { current: false })], world: { ...well, [token]: answer } });
add('refresh with nothing to refresh with', [get(`${L}/issues/states?teamId=t-1`), get(`${L}/auth/status`)], { rows: [row(1, { expiresAt: null, refreshToken: null })] });
add('refresh with an own client', [get(`${L}/issues/states?teamId=t-1`)], { rows: [gone] });

const bad: Record<string, Answer> = { '401': { status: 401, json: {} }, '400': { status: 400, json: { errors: [{ message: 'odd' }] } }, '429': { status: 429, text: 'slow' }, '500': { status: 500, text: 'x' }, '302': { status: 302, headers: { location: 'https://else.example/' } }, 'no JSON': { text: '<html>' }, 'an empty list': ok([]), 'no data': ok({}), 'empty data': ok({ data: {} }),
  'an error': ok({ errors: [{ message: 'Broken', extensions: { code: 'INTERNAL' } }] }), 'not found': ok({ errors: [{ message: 'Entity not found: Issue' }] }), 'a user error': ok({ errors: [{ message: 'x', extensions: { userError: true, userPresentableMessage: 'Say it better' } }] }), 'a validation error': ok({ errors: [{ message: 'Argument Validation Error', extensions: { code: 'INVALID_INPUT', validationErrors: [{}, { constraints: { a: '', b: 'id must be a UUID' } }] } }] }), 'no answer': { drop: true } };
const asked: Record<string, Step[]> = {
  'viewer {': [get(`${L}/auth/status`), get(`${T}/auth/status`)], 'ListLinearIssues(': [get(views[0]!), get(views[1]!)], 'SearchLinearIssues(': [get(`${L}/issues/list?query=words`), get(`${T}/items/list?query=words`)], 'GetLinearIssue(': [get(views[2]!), get(views[3]!), send('POST', `${L}/issues/update`, { id: 'ENG-5', stateId: 's' })],
  'TeamWorkflowStates(': [get(views[4]!), get(views[5]!)], 'IssueUpdate(': [send('POST', `${L}/issues/update`, { id: 'i-5', stateId: 's' }), send('POST', `${T}/items/update`, { id: 'i-5', stateId: 's' })], 'ListLinearTeams(': [get(views[6]!), get(views[7]!), send('PUT', `${L}/mapping`, { defaultProjectPath: '/p' }), send('PUT', `${T}/mapping`, { defaultProjectPath: '/p' })],
  'CommentCreate(': [on, send('POST', `${L}/session-status`, { kind: 'started', sessionId: 'ses_a', issueIdentifier: 'ENG-5', sessionOrigin: origin }), send('POST', `${T}/session-status`, { kind: 'started', sessionId: 'ses_b', identifier: 'ENG-5', sessionOrigin: origin }), off] };
for (const [has, steps] of Object.entries(asked)) for (const [fault, answer] of Object.entries(bad)) {
  // One account is lost at 401, so each request has a file of its own.
  for (const [i, step] of (has === 'CommentCreate(' ? [null] : steps).entries()) add(`${has.replace(/[({ ]+$/, '')} ${i}: ${fault}`, [fresh(), ...(step === null ? steps : [step])], { world: { ...well, [api]: cases({ [has]: answer }) } });
}
add('teams on pages', [fresh(), get(`${L}/mapping`)], { world: { ...well, [api]: [cases({ 'ListLinearTeams(': ok({ data: { teams: { nodes: [team], pageInfo: page() } } }) }), cases()] } });

// Signing in.
const state = { take: { where: 'authorizationUrl' } };
add('sign in', [send('POST', `${L}/auth/start`, { origin: 'desktop' }), get(`${L}/auth/status`), send('POST', `${T}/auth/start`, {}), get(`${T}/auth/status`), get('/linear/oauth/callback'), get('/linear/oauth/callback?error=access_denied&error_description=No%20%3Cb%3E'), get('/linear/oauth/callback?error=server_error'), get('/linear/oauth/callback?code=x&state=unknown'), get(`${T}/oauth/callback?code=x&state=y`)], { rows: [] });
const done = (answer: Answer): World => ({ ...well, [`${broker}/poll`]: [answer, { status: 404, json: { error: 'gone' } }] });
for (const [name, answer] of Object.entries<Answer>({ 'done': ok({ status: 'complete', code: 'the-code' }), 'refused': ok({ status: 'failed', error: 'access_denied', errorDescription: 'No' }), 'odd': ok({ status: 'else' }), 'broken': { status: 500, json: { error: 'down' } }, 'without a code': ok({ status: 'complete' }) }))
  add(`sign in through the broker: ${name}`, [send('POST', `${L}/auth/start`, {}), get(`${L}/auth/status`), get(`${L}/auth/status`)], { rows: [], files: { 'data/linear-auth.json': null }, world: done(answer) });
for (const [name, answer] of Object.entries<Answer>({ 'down': { status: 503, json: { error: 'Busy' } }, 'down without words': { status: 503, text: '' }, 'no JSON': { text: 'x' }, 'another address': ok({ redirectUri: 'https://else.example/callback' }), 'no answer': { drop: true } }))
  add(`the broker does not start: ${name}`, [send('POST', `${L}/auth/start`, {}), send('POST', `${T}/auth/start`, {})], { rows: [], world: { ...well, [`${broker}/start`]: answer } });
for (const auth of ['none', 'device'] as const) out.push(scene(`linear: as ${auth}`, [get(`${L}/auth/status`), get(`${L}/issues/list`), get(`${T}/items/list`), get('/api/tracker/providers'), send('PUT', `${L}/preferences`, { sessionComments: true }), send('DELETE', `${L}/auth`), send('POST', `${L}/auth/start`, {}), get('/api/pr-watch'), get('/linear/oauth/callback?error=x')].map((step) => ({ ...step, auth })), { world: well, files: files([row(1)]) }));
add('pull request watch', [get('/api/pr-watch'), send('DELETE', '/api/pr-watch/sessions/ses_none'), get('/api/pr-watch')]);
void state; void n; void revoke;
export default out;

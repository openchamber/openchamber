// Trackers that an extension brings: descriptors, sign-in, reads, writes and what stays after it is gone.
import { ok, scene, type Json, type Scene, type Step, type World } from '../scm/build.ts';
import { dropped, granted, installed, type Guest, type Rule } from '../scm/guest.ts';

const site = 'https://tracker.example.com';
const state = { id: 's-1', name: 'Doing', category: 'in-progress' };
const item = (n: number, more: Record<string, Json> = {}): Record<string, Json> => ({ id: `i-${n}`, identifier: `ACME-${n}`, title: `Item ${n}`, url: `${site}/issue/ACME-${n}`, state, ...more });
const full = item(5, { priority: 'high', labels: [{ id: 'l', name: 'Bug', color: '#ff0000' }], fields: [{ id: 'f', label: 'Points', value: '3' }], assignee: { name: 'Ann', avatarUrl: null },
  container: { id: 'c-1', key: 'ACME', name: 'Acme', kind: 'board', parent: { id: 'c-0', key: null, name: 'All' } }, parent: item(1), progress: { total: 3, done: 1, more: false }, updatedAt: '2026-01-02T00:00:00Z' });
const rules: Record<string, Rule> = {
  'auth.probe': { data: { supported: true } },
  'auth.verify': { data: { account: { id: 'u-1', login: 'worker', name: 'Worker', avatarUrl: 'https://example.com/w.png' } } },
  'auth.status': { data: { account: { id: 'u-1', login: 'worker' }, instance: site } },
  'items.list': { data: { items: [full, item(6, { state: null })], cursor: 'next', hasMore: true } },
  'items.get': { data: { item: { ...full, description: '# Words', comments: [{ id: 'm', body: 'Hi', createdAt: null, author: null }], children: [item(7)], childrenMore: true } } },
  'items.updateState': { verb: 'POST', data: { item: { ...full, state: { id: 's-2', name: 'Done', category: 'done' } } } },
  'items.liveSummaries': { data: { items: [{ identifier: 'ACME-5', title: 'Item 5', state: { name: 'Doing', category: 'in-progress' } }] } },
  'states.list': { data: { states: [{ id: 's-2', name: 'Done', category: 'done', position: 2 }, { id: 's-1', name: 'Doing', category: 'in-progress', position: 1 }, { id: 's-0', name: 'Odd', category: null, position: 0 }] } },
  'containers.list': { data: { containers: [{ id: 'c-1', key: 'ACME', name: 'Acme' }, { id: 'c-2', key: null, name: 'Other', kind: 'sprint' }] } },
  'filters.list': { data: { filters: [{ id: 'mine', name: 'Mine' }] } },
  'comments.create': { verb: 'POST', data: { comment: { id: 'm-1' } } },
};
export const offer = (more: Record<string, Json> = {}): Record<string, Json> => ({ tracker: { wire: 1, label: 'Acme Track', instances: { kind: 'user', label: 'Server', placeholder: site },
  auth: { token: { header: 'authorization', scheme: 'bearer', scopes: ['read'], createPath: '/tokens' }, oauth: { authorizeUrl: '/hub/auth', tokenUrl: '/hub/token', scopes: ['all'] } },
  capabilities: { multipleAccounts: true, stateUpdate: true, labels: true, priority: true, fields: true, comments: true, children: true, projectMapping: true, sessionComments: true, filters: { people: true, priority: true, saved: true } },
  stateFilters: ['open', 'all', 'done'], identifier: 'key-number', urls: { item: ['/issue/{id}', '/issue/{id}/{segment}'] }, ...more } });
const guest = (more: Partial<Guest> = {}, changed: Record<string, Rule> = {}, part: Record<string, Json> = {}): Guest => ({ id: 'acmetrack', name: 'Acme', provides: ['tracker'], contributes: offer(part), rules: { ...rules, ...changed }, ...more });
const T = '/api/tracker/ext-acmetrack';
const world: World = { [`GET ${site}/*`]: ok({ fine: true }, { etag: '"e"', 'x-ratelimit-left': '5', 'x-other': 'no' }), [`POST ${site}/*`]: ok({ fine: true }),
  [`POST ${site}/hub/token`]: ok({ access_token: 'invented-access', refresh_token: 'invented-refresh', expires_in: 3600, token_type: 'Bearer' }) };
const get = (path: string): Step => ({ target: path });
const send = (method: string, path: string, body?: Json): Step => ({ method, target: path, ...(body === undefined ? {} : { body }) });
const out: Scene[] = [];
const add = (name: string, steps: Step[], one: Guest | Guest[] = guest(), more: { world?: World; mine?: string; files?: NonNullable<Scene['files']> } = {}) => {
  const all = Array.isArray(one) ? one : [one];
  out.push(scene(`extension trackers: ${name}`, [...all.map(granted), ...steps, ...all.map(dropped)], { skip: '^guest-plugin-secret-bindings', world: more.world ?? world, ...(more.mine ? { mine: more.mine } : {}), files: { ...installed(...all), ...more.files } }));
};
const login = (more: Record<string, Json> = {}) => send('POST', `${T}/auth/token`, { instance: site, token: 'invented-token', ...more });
const list = get('/api/tracker/providers?patterns=full');
const views = ['/auth/status', '/items/list', '/items/get?id=ACME-5', '/states?containerId=c-1', '/filters', '/mapping', '/preferences'].map((path) => get(`${T}${path}`));

add('offered', [list, get('/api/tracker/providers'), ...views]);
// The old server lists the addresses of a new account a moment after the sign-in.
add('signed in', [{ ...login(), settle: 500 }, list, ...views, login(), get(`${T}/auth/status`)]);
add('sign-in refused', [login({ token: '' }), login({ token: 'x'.repeat(4097) }), login({ instance: '' }), login({ instance: 'nonsense' }), login({ instance: 'http://tracker.example.com' }), login({ instance: 'tracker.example.com/path' }), login({ accountId: 'nobody' }), login(), get(`${T}/auth/status`)],
  guest({}, { 'auth.verify': { error: { message: 'Bad token', code: 'NO', status: 401 } } }));
add('server says 401', [login(), get(`${T}/auth/status`)], guest(), { world: { [`GET ${site}/*`]: { status: 401, json: { message: 'no' } } } });
add('server away', [login()], guest(), { world: { [`GET ${site}/*`]: { drop: true } } });
add('not this product', [login()], guest({}, { 'auth.probe': { data: { supported: false, message: 'Another product' } } }));
add('lists', [login(), ...['state=all&people=me&priority=high&query=words&containerId=c-1', 'savedFilter=mine&cursor=next', 'state=odd', 'people=odd', 'priority=odd', 'query=ACME-5', `query=${encodeURIComponent(`${site}/issue/ACME-5/slug`)}`, `instance=${encodeURIComponent(site)}`, 'instance=https%3A%2F%2Felse.example', 'account=nobody'].map((q) => get(`${T}/items/list?${q}`)),
  get(`${T}/items/get`), get(`${T}/items/get?id=${encodeURIComponent(`${site}/issue/ACME-5`)}`), get(`${T}/items/get?id=nonsense`), get(`${T}/states`), get(`${T}/filters?account=nobody`)]);
add('writes', [login(), send('POST', `${T}/items/update`, { id: 'i-5', stateId: 's-2' }), send('POST', `${T}/items/update`, { id: 'i-5' }), send('POST', `${T}/comments`, { identifier: 'ACME-5', body: 'Words' }), send('POST', `${T}/comments`, { identifier: 'ACME-5', body: '' }), send('POST', `${T}/comments`, { identifier: 'odd one', body: 'Words' }),
  send('POST', `${T}/comments`, { identifier: 'ACME-5', body: 'Words', account: 'nobody' }), send('PUT', `${T}/mapping`, { defaultProjectPath: '/p/one', containerProjectPaths: { 'c-1': '/p/two', 'c-9': '/p/nine' } }), get(`${T}/mapping`), send('PUT', `${T}/mapping`, { containerProjectPaths: { 'c-1': 5 } }), send('PUT', `${T}/preferences`, { sessionComments: true }), get(`${T}/preferences`)]);
add('comments of a chat', [login(), send('POST', `${T}/session-status`, { kind: 'started', sessionId: 'ses_a', identifier: 'ACME-5' }), send('PUT', `${T}/preferences`, { sessionComments: true }), send('POST', `${T}/session-status`, { kind: 'started', sessionId: 'ses_a', identifier: 'ACME-5', sessionOrigin: 'https://chat.example.com' }),
  send('POST', `${T}/session-status`, { kind: 'started', sessionId: 'ses_a', identifier: 'ACME-5' }), send('POST', `${T}/session-status`, { kind: 'completed', sessionId: 'ses_a' }), send('POST', `${T}/session-status`, { kind: 'failure', sessionId: 'ses_a' }), send('POST', `${T}/session-status`, { kind: 'completed', sessionId: 'ses_none' }), send('POST', `${T}/session-status`, { kind: 'odd', sessionId: 'ses_a' })]);
// The chat itself tells its item when it ends.
{
  const run = process.env.RUN ?? (Math.floor(Date.now() / 1000) % 1e7).toString(36), location = { directory: '/p/project' };
  const post = (kind: string, sessionId: string) => send('POST', `${T}/session-status`, { kind, sessionId, identifier: 'ACME-5', sessionOrigin: 'https://chat.example.com' });
  let n = 0;
  const ends = (name: string, events: [string, Record<string, Json>][], more: { off?: boolean; other?: boolean } = {}) => {
    const id = `ses_${run}k${n += 1}`, other = `ses_${run}k${n += 1}`;
    add(`a chat ${name}`, [login(), send('PUT', `${T}/preferences`, { sessionComments: true }), post('started', id), ...(more.off ? [send('PUT', `${T}/preferences`, { sessionComments: false })] : []),
      ...events.map(([type, data], i): Step => ({ target: '', events: [{ id: `evt_${id}_${i}`, type, created: Date.now(), location, data: { sessionID: more.other ? other : id, ...data } }], settle: 1500 })),
      get(`${T}/preferences`), { target: '', events: [id, other].map((one) => ({ id: `evt_${one}_gone`, type: 'session.deleted', created: Date.now(), location, data: { sessionID: one } })), settle: 300 }], guest(), { mine: id });
    const row = { data: { id, title: 'Tidy the shed', agent: 'build', model: { id: 'm', providerID: 'p' }, location, time: { created: 1, updated: 2 }, cost: 0, tokens: {} } };
    out[out.length - 1]!.skip += '|^GET /api/(session|experimental|credential)';
    out[out.length - 1]!.core = { [`GET /api/session/${id}`]: { json: row }, [`GET /api/session/${other}`]: { json: { data: { ...row.data, id: other } } }, 'GET /api/session/active': { json: { data: {} } } };
  };
  ends('finishes', [['session.execution.succeeded', {}]]);
  ends('finishes twice', [['session.execution.succeeded', {}], ['session.execution.succeeded', {}]]);
  ends('fails', [['session.execution.failed', { error: { type: 'provider', message: 'Broken' } }]]);
  ends('is stopped', [['session.execution.interrupted', { reason: 'user' }]]);
  ends('finishes, comments off', [['session.execution.succeeded', {}]], { off: true });
  ends('of another item finishes', [['session.execution.succeeded', {}]], { other: true });
}
add('browser sign-in', [send('POST', `${T}/auth/start`, { instance: site }), send('PUT', `${T}/auth/oauth-client`, { instance: site, clientId: 'invented-client', clientSecret: 'invented-secret' }), get(`${T}/auth/status`), { ...send('POST', `${T}/auth/start`, { instance: site }), take: { url: 'url' } }, get(`${T}/oauth/callback?state=odd&code=c`), get(`${T}/oauth/callback?error=access_denied&error_description=No`), send('POST', `${T}/auth/cancel`, { attempt: 'odd' }), send('POST', `${T}/auth/cancel`, {}), get(`${T}/auth/status`), send('PUT', `${T}/auth/oauth-client`, { instance: site, clientId: '' })]);
add('sign-out and several accounts', [login(), { ...get(`${T}/auth/status`), take: { account: 'accounts.0.id' } }, send('POST', `${T}/auth/activate`, { accountId: '{{account}}' }), send('POST', `${T}/auth/activate`, { accountId: 'nobody' }), send('POST', `${T}/auth/activate`, {}), send('DELETE', `${T}/auth`), get(`${T}/auth/status`), send('DELETE', `${T}/auth`)]);
add('turned off and on', [login(), send('PUT', '/api/guests/acmetrack/enabled', { enabled: false }), list, ...views.slice(0, 2), send('PUT', '/api/guests/acmetrack/enabled', { enabled: true }), list, ...views.slice(0, 2)]);
add('removed', [login(), send('DELETE', '/api/guests/acmetrack'), list, ...views.slice(0, 1)]);
add('without consent', [list, ...views.slice(0, 2)], guest({ grants: [] }));
for (const [name, rule] of Object.entries<Rule>({ 'not JSON': { raw: 'words' }, 'another shape': { data: { items: 5 } }, 'not an envelope': { raw: { items: [] } }, 'status 500': { raw: { ok: true, data: { items: [], cursor: null, hasMore: false } }, status: 500 }, 'an error': { error: { message: 'Too odd', code: 'ODD', status: 418 } },
  'an error without status': { error: { message: 'Too odd' } }, '401 of its own': { still: true, error: { message: 'No', code: 'NO', status: 401 } }, 'a write in a read': { verb: 'POST', data: { items: [], cursor: null, hasMore: false } }, 'another server': { more: { path: '//else.example/x' } }, 'an unknown key': { data: { items: [item(5, { extra: 1 })], cursor: null, hasMore: false } },
  'a headers wish': { more: { headers: { accept: 'text/plain', cookie: 'a' } }, data: { items: [], cursor: null, hasMore: false } }, 'needs attention': { data: { items: [], cursor: null, hasMore: false }, health: { state: 'needs-attention', reason: 'Renew it' } } })) add(`service answers ${name}`, [login(), get(`${T}/items/list`), get(`${T}/auth/status`)], guest({}, { 'items.list': rule }));
add('token refused later', [login(), get(`${T}/items/list`), get(`${T}/auth/status`), get(`${T}/items/list`)], guest(), { world: { [`GET ${site}/*`]: [ok({}), ok({}), { status: 401, json: {} }] } });
const service = { auth: { login: { hint: 'Sign in with the tool' } } };
add('service signs in itself', [list, ...views, login(), send('DELETE', `${T}/auth`), send('POST', `${T}/items/update`, { id: 'i-5', stateId: 's-2' })], guest({}, {}, service));
add('service is signed out', [...views], guest({}, { 'auth.status': { data: { account: null } } }, service));
add('fixed server', [list, send('POST', `${T}/auth/token`, { token: 'invented-token' }), ...views], guest({}, {}, { instances: { kind: 'fixed', origin: site } }));
add('basic sign-in', [login(), login({ username: 'worker' }), get(`${T}/items/list`)], guest({}, {}, { auth: { token: { header: 'authorization', scheme: 'basic', username: true, scopes: [] } } }));
add('few abilities', [list, login(), ...views, send('POST', `${T}/comments`, { identifier: 'ACME-5', body: 'Words' }), send('POST', `${T}/items/update`, { id: 'i-5', stateId: 's-2' })], guest({}, {}, { capabilities: { multipleAccounts: false, stateUpdate: false, labels: false, priority: false, fields: false, filters: { people: false, priority: false, saved: false } } }));
add('accounts of an older version', [...views.slice(0, 3)], guest(), { files: { 'data/tracker-accounts.json': { version: 1, trackers: { 'ext-acmetrack': { instance: site, accounts: [{ id: 'u-1', login: 'worker', revision: '00000000-0000-4000-8000-000000000001', connectedAt: 1700000000000, status: 'valid', credential: { kind: 'token', token: 'invented-token', login: null } }], activeAccountId: 'u-1' } } } } });
add('a broken account file', [...views.slice(0, 2), login()], guest(), { files: { 'data/tracker-accounts.json': { raw: 1 } } });
export default out;

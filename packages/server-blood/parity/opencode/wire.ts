// Sign-ins, provider checks against a real address, saved provider edits, and every address as every caller.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Json } from '../model.ts';
import { del, get, post, put, type Scene, type Step } from './scenes.ts';

const home = 'home/.config/opencode';
const at = '?directory=%2Fp%2Fproject';
const far = 4102444800000;
// run.ts answers here for the outside world.
export const OUTSIDE = 45871;
const outside = `http://127.0.0.1:${OUTSIDE}`;
const json = (value: Json) => JSON.stringify(value, null, 2);

export const wire = (): Scene[] => {
const signIn = (data: Json, status?: number) => ({ ...(status ? { status } : {}), body: { data } });
const machineStart = (query: string, more: Record<string, Json> = {}) => signIn({ mode: 'auto', url: `https://login.invalid/authorize?state=s1&redirect_uri=${encodeURIComponent(query)}`, attemptID: 'try1', instructions: 'Open it', time: { expires: far, created: 1 }, ...more });
const start = '/api/integration/stub/connect/oauth';
const hub = { who: 'hub' } as const;
const code = (value: Json, more: Partial<Step> = {}): Step => post(`${start}/try1/callback`, { code: value }, { ...hub, ...more });
const back = `${outside}/back?fixed=1`;
const pending = { 'GET /api/integration/stub/connect/oauth/try1': signIn({ status: 'pending' }) };
const machine: Scene[] = [
  { id: 'oauth machine callback', opencode: { [`POST ${start}`]: machineStart(back), ...pending }, steps: [
    code(`${back}&code=c&state=s1`), post(start, { methodID: 'x', inputs: {} }, hub), post(`${start}/try1/callback`, { code: `${back}&code=c&state=s1` }), post(`${start}/try1/callback`, { code: 'x' }, { who: 'device' }), post(`${start}/try1/callback`, { code: 'x' }, { who: 'none' }),
    post(`${start}/other/callback`, { code: `${back}&code=c&state=s1` }, hub), code(''), code(7), code(null), code('not an address'), code(`${back}&state=s1`), code(`${back}&code=&state=s1`), code(`${back}&code=a&code=b&state=s1`), code(`${back}&code=c`), code(`${back}&code=c&state=s2`), code(`${back}&code=c&state=s1&state=s1`),
    code(`${outside}/back?code=c&state=s1`), code(`${outside}/other?fixed=1&code=c&state=s1`), code(`http://localhost:${OUTSIDE}/back?fixed=1&code=c&state=s1`), code(`${back}&code=c&state=s1#x`), code(`http://u:p@127.0.0.1:${OUTSIDE}/back?fixed=1&code=c&state=s1`), code(`x${'y'.repeat(16_384)}`),
    code(`${back}&code=c&state=s1`, { headers: { 'x-opencode-directory': '/p/project' } }), code(`${back}&code=c%20d&state=s1&extra=%D1%8F`), code(`${back}&code=c&state=s1`),
    post(start, {}, hub), del(`${start}/try1`, undefined, hub), code(`${back}&code=c&state=s1`), post(start + at, {}, hub), code(`${back}&code=c&state=s1`), post(`${start}/try1/callback${at}`, { code: `${back}&code=c&state=s1` }, hub),
    post(start, { a: 1 }), post(start, {}, { who: 'device' }), post(start, {}, { who: 'none' }), del(`${start}/try1`), del(`${start}/try1`, undefined, { who: 'device' }), del(`${start}/try1`, undefined, { who: 'none' }), post(start, undefined, { ...hub, raw: '{' }), post(start, undefined, hub) ] },
  ...Object.entries({ closed: 'http://127.0.0.1:1/back', refused: `${outside}/fail`, moved: `${outside}/moved` }).map(([id, url]): Scene => ({ id: `oauth machine callback ${id}`, opencode: { [`POST ${start}`]: machineStart(url), ...pending }, steps: [post(start, {}, hub), code(`${url}?code=c&state=s1`)] })),
  ...Object.entries({ https: 'https://127.0.0.1:9/back', 'another host': 'http://login.invalid:80/back', 'no port': 'http://127.0.0.1/back', user: 'http://u@127.0.0.1:9/back', hash: 'http://127.0.0.1:9/back#x', none: '' }).map(([id, url]): Scene => ({ id: `oauth machine address ${id}`, opencode: { [`POST ${start}`]: machineStart(url), ...pending }, steps: [post(start, {}, hub), code('http://127.0.0.1:9/back?code=c&state=s1')] })),
  { id: 'oauth machine finished meanwhile', opencode: { [`POST ${start}`]: machineStart(back), 'GET /api/integration/stub/connect/oauth/try1': signIn({ status: 'complete' }) }, steps: [post(start, {}, hub), code(`${back}&code=c&state=s1`), code(`${back}&code=c&state=s1`)] },
  { id: 'oauth machine status fails', opencode: { [`POST ${start}`]: machineStart(back), 'GET /api/integration/stub/connect/oauth/try1': signIn({}, 500) }, steps: [post(start, {}, hub), code(`${back}&code=c&state=s1`)] },
  { id: 'oauth machine expired', opencode: { [`POST ${start}`]: machineStart(back, { time: { expires: 5 } }), ...pending }, steps: [post(start, {}, hub), code(`${back}&code=c&state=s1`)] },
  { id: 'oauth machine by code', opencode: { [`POST ${start}`]: machineStart(back, { mode: 'code' }), ...pending }, steps: [post(start, {}, hub), code(`${back}&code=c&state=s1`)] },
  { id: 'oauth machine refused', opencode: { [`POST ${start}`]: signIn({ error: 'secret words' }, 418) }, steps: [post(start, {}, hub), post(start, {}), post(start, {}, { who: 'device' })] },
  { id: 'oauth machine odd answer', opencode: { [`POST ${start}`]: { body: [1, 'x'] } }, steps: [post(start, {}, hub), post(start, {})] },
];

const redirect = 'https://chat.example/api/mcp/oauth/docs/callback';
const remote = { type: 'remote', url: 'https://mcp.invalid' };
const own = { ...remote, oauth: { client_id: 'c', redirect_uri: redirect, callback_port: OUTSIDE } };
const store = json({ assignments: { [String(OUTSIDE)]: { name: 'docs', redirectUri: redirect } } });
// The cookie has another name at another address, a device needs none.
const from = { who: 'device' as const, headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'chat.example', origin: 'https://chat.example' } };
const mcp = '/api/integration/mcp_docs/connect/oauth';
const integration = { 'GET /api/integration/mcp_docs': { body: { data: { id: 'mcp_docs', name: 'docs', metadata: { source: 'mcp' } } } } };
const mcpStart = (uri: string, more: Record<string, Json> = {}) => ({ [`POST ${mcp}`]: signIn({ url: `https://login.invalid/a?state=s1&redirect_uri=${encodeURIComponent(uri)}`, attemptID: 'try1', time: { expires: far }, ...more }) });
const callback = (query: string, more: Partial<Step> = {}): Step => get(`/api/mcp/oauth/docs/callback?${query}`, more);
const mcpScene = (id: string, entry: Json | undefined, opencode: Scene['opencode'], steps: Step[], files: Scene['files'] = {}): Scene => ({ id: `oauth mcp ${id}`, files: { [`${home}/opencode.json`]: json(entry === undefined ? {} : { mcp: { servers: { docs: entry } } }), ...files }, opencode: { ...integration, ...opencode }, steps });
const owned = { 'data/mcp-oauth-assignments.json': store };
const mcps: Scene[] = [
  mcpScene('own address', own, mcpStart(redirect), [ callback('state=s1&code=c'), post(mcp, { methodID: 'x' }), callback('state=s2&code=c'), get('/api/mcp/oauth/other/callback?state=s1&code=c'), callback('code=c'), callback('state=s1&code=c%20d&iss=i&extra=1&error=e&error=f'), callback('state=s1&code=c'),
    post(mcp, {}), callback('state=s1&error=denied&error_description=No%20thanks', { who: 'none' }), post(mcp, {}), post(mcp, {}), del(`${mcp}/try1`), callback('state=s1&code=c'), post(mcp, {}, { who: 'device' }), callback('state=s1&code=c', { who: 'device' }), post(mcp, {}, { who: 'hub' }), callback('state=s1&code=c', { who: 'hub' }),
    post(mcp, {}, { who: 'none' }), post(mcp + at, {}), callback('state=s1&code=c'), post(mcp, {}, { headers: { 'x-opencode-directory': '/p/project' } }), post(mcp, {}, { headers: { 'x-opencode-directory': '/p/none' } }), post(`${mcp}?location%5Bdirectory%5D=%2Fp%2Fnone`, {}), post(mcp, undefined, { raw: '{' }) ], owned),
  mcpScene('own address without state', own, mcpStart(redirect, { url: `https://login.invalid/a?redirect_uri=${encodeURIComponent(redirect)}` }), [post(mcp, {})], owned),
  mcpScene('own address refused', own, { [`POST ${mcp}`]: signIn({ error: 'busy' }, 409) }, [post(mcp, {})], owned),
  mcpScene('broken store', own, mcpStart(redirect), [post(mcp, {})], { 'data/mcp-oauth-assignments.json': '{' }),
  mcpScene('store without assignments', own, mcpStart(redirect), [post(mcp, {})], { 'data/mcp-oauth-assignments.json': '{}' }),
  mcpScene('address of the user', own, mcpStart(redirect), [post(mcp, {}), post(mcp, {}, from), callback('state=s1&code=c')]),
  mcpScene('nothing set', remote, mcpStart(redirect), [post(mcp, { a: 1 })]),
  mcpScene('prepares an address', remote, mcpStart(redirect), [post(mcp, {}, from), get('/api/config/mcp/docs'), callback('state=s1&code=c')]),
  mcpScene('keeps other addresses', { ...own, url: 'https://second.invalid' }, mcpStart('https://new.example/api/mcp/oauth/docs/callback'), [post(mcp, {}, { headers: { ...from.headers, 'x-forwarded-host': 'new.example', origin: 'https://new.example' } })], owned),
  mcpScene('keeps addresses in order', remote, mcpStart(redirect), [post(mcp, {}, from), post(mcp, {}, from), callback('state=s1&code=c')], { 'data/mcp-oauth-assignments.json': json({ assignments: { '60001': { name: 'late', redirectUri: 'https://chat.example/api/mcp/oauth/late/callback' }, '1455': { name: 'early', redirectUri: 'https://chat.example/api/mcp/oauth/early/callback' } } }) }),
  ...([[{ 'x-forwarded-host': 'chat.example' }], [{ 'x-forwarded-proto': 'http', 'x-forwarded-host': 'chat.example:8080' }], [{ 'x-forwarded-proto': 'https, http', 'x-forwarded-host': 'Chat.Example:443, inner' }], [{ 'x-forwarded-proto': 'ftp', 'x-forwarded-host': 'chat.example' }], [{ 'x-forwarded-proto': 'https', 'x-forwarded-host': '127.0.0.2:5' }], [{ 'x-forwarded-proto': 'https', 'x-forwarded-host': 'bad host' }], [{ 'x-forwarded-proto': 'https', 'x-forwarded-host': '[::2]:7' }]] as const).map(([headers], i) =>
    mcpScene(`seen at address ${i}`, remote, mcpStart(redirect), [post(mcp, {}, { who: 'device', headers }), get('/api/config/mcp/docs')])),
  mcpScene('sign-in switched off', { ...remote, oauth: false }, mcpStart(redirect), [post(mcp, {}, from)]),
  mcpScene('local server', { type: 'local', command: ['true'] }, mcpStart(redirect), [post(mcp, {}, from)]),
  mcpScene('unknown server', undefined, mcpStart(redirect), [post(mcp, {}, from)]),
  mcpScene('not an MCP server', own, { ...mcpStart(redirect), 'GET /api/integration/mcp_docs': { body: { data: { name: 'docs', metadata: { source: 'plugin' } } } } }, [post(mcp, {}, from)], owned),
  mcpScene('integration missing', own, { 'GET /api/integration/mcp_docs': { status: 404, body: { message: 'gone' } } }, [post(mcp, {}, from)], owned),
];

const url = `${outside}/v1`;
const discovery: Json[] = [
  { baseURL: url }, { baseURL: url, apiKey: 'good' }, { baseURL: url, apiKey: 'good', enrich: false }, { baseURL: `${url}/`, apiKey: 'good' }, { baseURL: url, apiKey: 'good', headers: { 'X-One': '1' } }, { baseURL: url, headers: { Authorization: 'Bearer good' } },
  { baseURL: url, apiKey: 'good', modelsPath: '/list' }, { baseURL: url, apiKey: 'good', modelsPath: '/models', format: 'openai' }, { baseURL: url, apiKey: 'good', discovery: { format: 'openai' } }, { baseURL: url, providerID: 'here' }, { baseURL: url, providerID: 'here', apiKey: 'good' }, { baseURL: url, providerID: 'none' }, { baseURL: `${url}/other`, providerID: 'here' },
  ...['empty', 'wrong', 'text', 'fail', 'missing', 'moved', 'limited', 'forbidden', 'named', 'rich', 'twice'].map((kind) => ({ baseURL: `${outside}/${kind}`, apiKey: 'good' })),
];
const hereFile = { [`${home}/opencode.json`]: json({ providers: { here: { name: 'Here', package: '@ai-sdk/openai-compatible', settings: { baseURL: url, apiKey: 'good' }, models: { m1: { name: 'M1', limit: { context: 10, output: 5 } }, m2: { name: 'M2' } } } } }) };
const key = { type: 'key', id: 'key', label: 'Key' };
const edit = (more: Record<string, Json>) => ({ providerID: 'here', version: '<shown version>', models: [], ...more });
const view = get(`/api/provider/here/labels/machine?machineOnly=1`);
const edits = ([
  { name: 'Renamed' }, { models: [{ id: 'm1', name: 'First' }] }, { models: [{ id: 'none', name: 'X' }] }, { add: [{ id: 'm9', name: 'Ninth' }] }, { add: [{ id: 'm1', name: 'Again' }] }, { remove: ['m2'] }, { remove: ['none'] }, { limits: [{ id: 'm1', context: 20, output: null }] }, { limits: [{ id: 'm2', context: 7 }] }, { metadata: [{ id: 'm1', fields: { tools: true } }] },
] as Record<string, Json>[]).flatMap((more) => [view, post('/api/provider/edit/machine?machineOnly=1', edit(more))]);
const moved = { providerID: 'here', version: '<shown version>', key: 'new-key', baseURL: `${outside}/v2`, attempt: '11111111-1111-4111-8111-111111111111' };
const document = (base: string) => ({
  'GET /api/config': { body: [{ type: 'document', path: '/p/home/.config/opencode/opencode.json', info: { providers: { here: { name: 'Here' } } } }] },
  'GET /api/provider/here': { body: { location: { directory: '/p/project' }, data: { id: 'here', name: 'Here', integrationID: 'here', activation: 'manual', package: '@ai-sdk/openai-compatible', settings: { baseURL: base } } } },
  'GET /api/integration': { body: { location: { directory: '/p/project' }, data: [{ id: 'here', name: 'Here', methods: [key], connections: [{ type: 'credential', id: 'cred1', label: 'One' }] }] } },
});
const create = { providerID: 'fresh', attempt: '11111111-1111-4111-8111-111111111111', scope: 'user', hasCredential: true, key: 'new-key', config: { name: 'Fresh', package: '@ai-sdk/openai-compatible', settings: { baseURL: url }, models: { m: { name: 'M' } } } };
const made = '/api/provider/create/machine?machineOnly=1';
const providers: Scene[] = [
  ...['/api/provider/discover-models', '/api/provider/discover-models/machine?machineOnly=1'].map((target): Scene => ({ id: `discovery answers ${target}`, files: hereFile, steps: discovery.flatMap((body) => [post(target, body), ...(body === discovery[1] ? [post(target, body, { who: 'device' }), post(target, body, { who: 'hub' }), post(target, body, { who: 'none' })] : [])]) })),
  { id: 'provider labels saved', files: hereFile, steps: [...edits, view, post('/api/provider/edit-connection/machine?machineOnly=1', edit({ header: { name: 'X-Two', value: '2' } })), view, post('/api/provider/edit-connection/machine?machineOnly=1', edit({ name: 'By device' }), { who: 'device' }), view, post('/api/provider/edit/machine?machineOnly=1', edit({ name: 'By hub' }), { who: 'hub' })] },
  { id: 'provider address saved', files: hereFile, opencode: document(`${outside}/v2`), steps: [view, post('/api/provider/edit-connection/machine?machineOnly=1', moved), view] },
  { id: 'provider address copied', files: hereFile, opencode: document(url), steps: [view, post('/api/provider/edit-connection/machine?machineOnly=1', { ...moved, copyID: 'copy' }), get('/api/provider/copy/labels/machine?machineOnly=1')] },
  { id: 'provider address defined elsewhere', files: hereFile, steps: [view, post('/api/provider/edit-connection/machine?machineOnly=1', moved)] },
  { id: 'provider created', steps: [post(made, create), post(made, create), post(made, { ...create, key: 'second' }), post(made, { ...create, attempt: '22222222-2222-4222-8222-222222222222' }), get('/api/provider/fresh/labels/machine?machineOnly=1'), del('/api/provider/fresh/auth?scope=all'), post(made, create), post(made, { ...create, providerID: 'byhub' }, { who: 'hub' })] },
  { id: 'provider created and connected', opencode: Object.fromEntries(['fresh', 'byhub', 'bydevice'].map((name) => [`POST /api/integration/${name}/connect/key`, { status: 204, body: null }])), steps: [
    post(made, create), view, post(made, create), post(made, { ...create, key: 'second' }), post(made, { ...create, attempt: '22222222-2222-4222-8222-222222222222' }), get('/api/provider/fresh/labels/machine?machineOnly=1'),
    post(made, { ...create, providerID: 'byhub' }, { who: 'hub' }), post(made, { ...create, providerID: 'bydevice' }, { who: 'device' }), post(made, { ...create, providerID: 'nobody' }, { who: 'none' })] },
  { id: 'provider creation refused by OpenCode', opencode: { 'POST /api/integration/fresh/connect/key': { status: 400, body: { _tag: 'InvalidRequestError', message: 'No such key' } } }, steps: [post(made, create), post(made, create), get('/api/provider/fresh/labels/machine?machineOnly=1')] },
  { id: 'provider removed with its accounts', files: hereFile, opencode: { ...document(url), 'GET /api/credential': { body: { data: [{ id: 'cred1', integrationID: 'here', label: 'One', type: 'key' }, { id: 'cred2', integrationID: 'here', label: 'Two', type: 'key' }, { id: 'cred3', integrationID: 'other', type: 'key' }] } } }, steps: [get('/api/provider/here/removal-check'), ...['auth', 'user', 'project', 'custom', 'all', 'bad'].map((scope) => del(`/api/provider/here/auth?scope=${scope}`)), del('/api/provider/here/auth')] },
];

// Streams answer without an end: their beginning is enough here.
const stream = { headers: { accept: 'text/event-stream' }, first: true };
const sessions: Step[] = ['/api/session', '/api/session?limit=1', '/api/session/ses_parity', '/api/session/ses_gone', '/api/session/ses_broken', '/api/session/ses_parity/message', '/api/session/ses_parity/message?limit=1&order=desc', '/api/session/ses_parity/message/msg_1', '/api/session/ses_parity/message/msg_published_1', '/api/session/a%2Fb/message/c%2Fd'];
const reads: Scene[] = [
  { id: 'sessions read', steps: sessions.flatMap((target) => [get(target), get(target, { who: 'device' }), get(target, { who: 'hub' }), get(target, { who: 'none' })]) },
  { id: 'events begin', steps: ['/api/event', '/api/global/event', `/api/event${at}`].flatMap((target) => [get(target, stream), get(target, { ...stream, who: 'device' }), get(target, { ...stream, who: 'hub' }), get(target, { ...stream, who: 'none' })]) },
];

// Every address of the group with a harmless body, as every caller. Updates and installs of OpenCode live in life.ts.
const rows = readFileSync(path.join(import.meta.dir, '../../lab/routes/old-server.tsv'), 'utf8').split('\n').map((line) => line.split('\t')).filter((row) => row[0]?.startsWith('03 '));
const callers: Scene[] = (['owner', 'device', 'hub', 'none'] as const).map((who) => ({ id: `every address as ${who}`, files: { [`${home}/agents/some.md`]: '---\ndescription: One\n---\nText', [`${home}/commands/some.md`]: 'Text', [`${home}/skills/some/SKILL.md`]: '---\nname: some\ndescription: One\n---\nText' }, steps: rows
  .filter(([, method, target = '']) => method !== 'ALL' && !/event$|upgrade$|install-v2$|skills\/install$|reload$|catalog/.test(target)).map(([, method = '', target = '']): Step => ({ method, target: target.replaceAll('{}', 'some'), who, ...(method === 'GET' ? {} : { body: {} }) })) }));

// The same addresses with names that need care: a folder, a space, an encoded percent, a dot. An unfinished escape is refused by both, each in its own words.
const named: Scene[] = ['team%2Fsome', 'team/some', 'two%20words', 'a%252Fb', '%2e%2e', '%D1%84', 'x'.repeat(300)].map((name) => ({ id: `every address with the name ${name.slice(0, 20)}`, files: { [`${home}/agents/team/some.md`]: '---\ndescription: One\n---\nText', [`${home}/commands/team/some.md`]: 'Text', [`${home}/commands/two words.md`]: 'Text' }, steps: rows
  .filter(([, method, target = '']) => method !== 'ALL' && target.includes('{}') && !/event$/.test(target) && !(name === 'team/some' && target.startsWith('/api/session/'))).map(([, method = '', target = '']): Step => ({ method, target: target.replace('{}', name).replaceAll('{}', 'some'), ...(method === 'GET' ? {} : { body: {} }) })) }));

// The same addresses for a folder nobody trusted yet: the old server also stopped its own questions to OpenCode.
const untrusted: Scene[] = (['owner', 'hub'] as const).flatMap((who) => ['query', 'header', 'location'].map((way): Scene => ({ id: `every address for an untrusted folder by ${way} as ${who}`, files: { 'fresh/opencode.json': '{"plugin":["a"],"model":"a/b"}', 'fresh/.opencode/skills/one/SKILL.md': '---\nname: one\ndescription: One\n---\nText' }, opencode: { ...integration, ...mcpStart(redirect) }, steps: [...rows
  .filter(([, method, target = '']) => method !== 'ALL' && !/event$|opencode\/(upgrade|install-v2)/.test(target)).map(([, method = '', target = '']) => [method, target.replaceAll('{}', 'some')] as const), ['POST', mcp] as const].map(([method, target]): Step => ({ who, method, target: way === 'header' ? target : `${target}?${way === 'query' ? 'directory' : 'location%5Bdirectory%5D'}=%2Fp%2Ffresh`, ...(way === 'header' ? { headers: { 'x-opencode-directory': '/p/fresh' } } : {}), ...(method === 'GET' ? {} : { body: {} }) })) })));

return [...machine, ...mcps, ...providers, ...reads, ...callers, ...named, ...untrusted, { id: 'settings saved by callers', steps: [get('/api/config/settings'), ...(['owner', 'device', 'hub', 'none'] as const).map((who) => put('/api/config/settings', { responseStyleEnabled: true }, { who }))] }];
};

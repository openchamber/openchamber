// Voice: what Settings reads and saves, speech from a provider and from OpenCode, local models and dictation.
// Everything outside is the stand-in, so no scene needs a key or a model.
//   RUN=daily takes the part that runs every day. Needs a stand with --world --managed
//   --env=OPENCHAMBER_ALLOW_REMOTE_OPENAI_COMPAT_URLS=true --env=INVENTED_KEY=invented-from-environment
import { createHash, createHmac } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import type { Json } from '../model.ts';
import type { Answer, Scene, Step, Talk } from '../scenes.ts';

void deflateSync;
const out: Scene[] = [];
const location = { directory: '/p/project', project: { id: 'project', directory: '/p/project' } };
const list = (data: Json) => ({ json: { location, data } });
const ready = { 'GET /api/plugin': list([{ id: 'one' }]), 'GET /api/credential': { json: { data: [] } as Json }, 'GET /api/integration': list([]), 'GET /api/provider': list([]) };
const skip = 'remote-clients|^GET /api/(integration|plugin|agent|config|model/default|permission|form|command|reference|skill|mcp|session|experimental/migration|debug|generate|usage)|^(POST|DELETE) /api/(session|debug)|settings\\.json|opencode|^speech-models/\\.(staging|downloads)|^(agent|bundled|guides|extensions|skills|projects|run|drafts|chats)|plugins|\\.json\\.bak';
const clean = { 'data/voice-keys.json': null, 'data/speech-models': null } as Record<string, Json>;
// The server remembers the words of a dictation by its name, so every scene gives its own.
const own = (steps: Step[]): Step[] => steps.map((step) => (step.talk ? { ...step, talk: JSON.parse(JSON.stringify(step.talk).replace(/(\\?"dictationId\\?":\\?")(one|two)/g, `$1s${out.length}-$2`)) as Talk[] } : step));
const add = (name: string, scene: Omit<Scene, 'name'>) => out.push({ name, skip, ...scene, steps: own(scene.steps), core: { ...ready, ...scene.core }, world: scene.world ?? {}, files: { ...clean, ...scene.files } });
const get = (target: string): Step => ({ target });
const post = (target: string, body?: Json, more: Partial<Step> = {}): Step => ({ method: 'POST', target, ...(body === undefined ? {} : { body }), ...more });
const put = (target: string, body?: Json, more: Partial<Step> = {}): Step => ({ method: 'PUT', target, ...(body === undefined ? {} : { body }), ...more });
const json = { 'content-type': 'application/json' };

// --- who may ask ---
const calls: Step[] = [get('/api/voice/keys'), put('/api/voice/keys', { stt: 'invented-stt' }), get('/api/voice/key-providers'), get('/api/voice/opencode/models'), post('/api/voice/opencode/speech', {}), post('/api/voice/token', {}), post('/api/text/summarize', {}), post('/api/stt/transcribe', {}),
  post('/api/tts/speak', {}), post('/api/tts/voices', {}), post('/api/tts/voices/approval', {}), get('/api/tts/status'), get('/api/tts/say/status'), post('/api/tts/say/speak', { text: 'x' }), post('/api/dictation/tts/speak', {}), get('/api/dictation/status'),
  post('/api/dictation/models/nobody/download', {}), { method: 'DELETE', target: '/api/dictation/models/nobody' }, { target: '/api/dictation/ws', talk: [{ until: 'ready' }, { say: { type: 'ping' }, until: 'pong' }] }];
const callers: [string, Partial<Step>][] = [['the owner', {}], ['a phone', { auth: 'device' }], ['another machine', { auth: 'hub' }], ['nobody', { auth: 'none' }], ['a wrong key', { auth: 'none', headers: { authorization: 'Bearer oc_wrong' } }],
  ['a strange page', { headers: { origin: 'https://elsewhere.example', 'sec-fetch-site': 'cross-site' } }], ['a page without origin', { headers: { origin: 'null' } }], ['the session beside another machine', { auth: 'hub', both: true }]];
for (const [name, role] of callers) add(`by ${name}`, { steps: calls.map((step) => ({ ...step, ...role })) });

// --- requests that are not what they should be ---
const forms: [string, string, string?][] = [['POST', '/api/voice/opencode/speech'], ['POST', '/api/tts/speak'], ['POST', '/api/tts/voices'], ['POST', '/api/tts/voices/approval'], ['POST', '/api/tts/say/speak'], ['POST', '/api/dictation/tts/speak'], ['POST', '/api/dictation/models/nobody/download'], ['PUT', '/api/voice/keys'], ['POST', '/api/voice/token'], ['POST', '/api/text/summarize'], ['POST', '/api/stt/transcribe']];
const ws = (talk: Talk[], more: Partial<Step> = {}): Step => ({ target: '/api/dictation/ws', talk, ...more });
for (const [method, target] of forms) add(`${method} ${target} in other forms`, { steps: [...['', '{', '{}', 'null', '[]', '"x"', '7', '{"text":"a","text":"b"}'].flatMap((raw) => ['application/json', 'application/json; charset=utf-8', 'text/plain', ''].map((type): Step => ({ method, target, raw, headers: type ? { 'content-type': type } : {} }))),
  { method, target }, { method, target, raw: '\ufeff{}', headers: json }, { method, target: `${target}?a=1&a=2`, body: {} }, { method: 'PATCH', target, body: {} }, { target: `${target}/more` },
  // What a request without a voice began to fetch belongs to this scene.
  ws([{ pause: 1000 }])] });
for (const target of ['/api/voice/keys', '/api/voice/key-providers', '/api/voice/opencode/models', '/api/tts/status', '/api/tts/say/status', '/api/dictation/status', '/api/tts/speak', '/api/voice/token'])
  add(`reads of ${target}`, { steps: [get(target), { method: 'HEAD', target }, get(`${target}?x=1`), get(`${target}/`), { method: 'OPTIONS', target }, { method: 'DELETE', target }, { target, headers: { 'if-none-match': '*' } }] });
for (const size of [900, 1100, 16_000, 17_000, 120_000, 1_000_000, 1_060_000]) add(`bodies of ${size}`, { steps: forms.map(([method, target]) => ({ method, target, body: { pad: 'x'.repeat(size) } })) });

// --- saved keys ---
const state: Step[] = [get('/api/voice/keys')];
const patches: Json[] = [{ openai: 'invented-openai' }, { openaiCompatible: 'invented-server' }, { stt: 'invented-stt' }, { openai: '  spaced  ' }, { openai: '' }, { openai: null }, { openai: '   ' }, { openai: 7 }, { openai: 'x'.repeat(1024) }, { openai: 'x'.repeat(1025) }, { openai: 'і'.repeat(1024) }, { other: 'x' }, { openai: 'a', other: 'x' }, { openai: 7, stt: false }, { openai: ['x'] }, {}, [], null, 'x',
  { openai: 'a', openaiCompatible: 'b', stt: 'c' }, { openai: 'line\nbreak' }];
for (const patch of patches) add(`keys ${JSON.stringify(patch).slice(0, 50)} ${JSON.stringify(patch).length}`, { steps: [put('/api/voice/keys', patch), ...state, put('/api/voice/keys', { openaiCompatible: 'second' }), put('/api/voice/keys', { openai: null, stt: '' }), ...state] });
for (const server of ['https://speech.example.com/v1', 'http://127.0.0.1:9', 'HTTPS://Speech.Example.com:443/x?y', 'ftp://a', 'nonsense', '', 'https://user:pass@speech.example.com', 'https://мова.example'])
  add(`a key for ${server}`, { steps: [put(`/api/voice/keys?speechServer=${encodeURIComponent(server)}`, { openaiCompatible: 'invented-server' }), ...state, put(`/api/voice/keys?speechServer=${encodeURIComponent(server)}`, { openai: 'a' }), put(`/api/voice/keys?speechServer=${encodeURIComponent(server)}&speechServer=x`, { openaiCompatible: 'again' }), put('/api/voice/keys', { openaiCompatible: null })] });
const secret = 'invented-secret-of-more-than-32-letters';
const sign = (key: string) => createHmac('sha256', secret).update(key).digest('base64url');
const grant = (provider: string, key: string, entry?: string, origin = 'https://speech.example.com') => ({ provider, origin, ...(entry ? { entry } : {}), digest: sign(key) });
const stored: Record<string, Json> = { good: { openai: 'a', openaiCompatible: 'b', stt: 'c', openaiCompatibleOrigins: ['https://speech.example.com'], identitySecret: secret }, 'not json': '{', empty: '', list: [], 'nothing': 'null', numbers: { openai: 7, openaiCompatible: 'b' }, spaces: { openai: '  a ', stt: '  ' }, 'an odd origin': { openaiCompatible: 'b', openaiCompatibleOrigins: ['https://speech.example.com', 'https://speech.example.com/v1'] },
  'an odd approval': { openaiCompatible: 'b', providerApprovals: [grant('p', 'k'), { provider: '' }], identitySecret: secret }, 'a short secret': { openaiCompatible: 'b', identitySecret: 'short' }, more: { openai: 'a', future: { kept: true } } };
for (const [name, file] of Object.entries(stored)) add(`a file of keys, ${name}`, { files: { 'data/voice-keys.json': file }, steps: [...state, post('/api/tts/voices', { baseURL: 'https://speech.example.com/v1' }), put('/api/voice/keys', { stt: 'next' }), ...state] });

// --- providers whose key may be used ---
const provider = (id: string, settings: Json = {}, integrationID: string | null = id) => ({ id, name: `Provider ${id}`, ...(integrationID ? { integrationID } : {}), activation: 'manual', package: '@ai-sdk/openai-compatible', settings });
const entry = (integrationID: string, key: string, id = `cred_${integrationID}`, active = true) => ({ id, integrationID, label: 'Main', active, value: { type: 'key', key } });
const login = (integrationID: string, active = true) => ({ id: `oauth_${integrationID}`, integrationID, label: 'Login', active, value: { type: 'oauth', methodID: 'browser', access: `access-${integrationID}`, refresh: 'r', expires: 4_102_444_800_000 } });
const envRow = (id: string, name = 'INVENTED_KEY') => ({ id, name: id, methods: [], connections: [{ type: 'env', name }] });
const row = (id: string) => ({ id, name: id, methods: [], connections: [{ type: 'credential', id: `cred_${id}`, method: 'key', label: 'Main' }] });
type Setup = { providers: Json[]; credentials: Json[]; integrations?: Json[] };
const coreOf = ({ providers, credentials, integrations }: Setup) => ({ 'GET /api/provider': list(providers), 'GET /api/credential': { json: { data: credentials } }, 'GET /api/integration': list(integrations ?? (credentials as { integrationID: string; value: { type: string } }[]).filter((item) => item.value.type === 'key').map((item) => row(item.integrationID))) });
const base = 'https://speech.example.com/v1';
const setups: Record<string, Setup> = {
  'a saved key': { providers: [provider('acme', { baseURL: base })], credentials: [entry('acme', 'invented-acme')] },
  'two on one server': { providers: [provider('acme', { baseURL: base }), provider('beta', { baseURL: 'https://speech.example.com/other' })], credentials: [entry('acme', 'invented-acme'), entry('beta', 'invented-beta')] },
  'another login name': { providers: [provider('acme', { baseURL: base }, 'umbrella')], credentials: [entry('umbrella', 'invented-umbrella')] },
  'no login name': { providers: [provider('acme', { baseURL: base }, null)], credentials: [entry('acme', 'invented-acme')] },
  'a typed key': { providers: [provider('acme', { baseURL: base, apiKey: ' invented-typed ' })], credentials: [] },
  'a typed and a saved key': { providers: [provider('acme', { baseURL: base, apiKey: 'invented-typed' })], credentials: [entry('acme', 'invented-acme')] },
  'a key from the environment': { providers: [provider('acme', { baseURL: base })], credentials: [], integrations: [envRow('acme')] },
  'a typed name of the environment': { providers: [provider('acme', { baseURL: base, apiKey: '{env:INVENTED_KEY}' })], credentials: [] },
  'a typed name of nothing': { providers: [provider('acme', { baseURL: base, apiKey: '{env:MISSING_KEY}' })], credentials: [], integrations: [envRow('acme')] },
  'the environment beside a typed key': { providers: [provider('acme', { baseURL: base, apiKey: 'invented-typed' })], credentials: [], integrations: [envRow('acme')] },
  'the free OpenCode': { providers: [provider('opencode', { baseURL: base, apiKey: 'public' }), provider('acme', { baseURL: base, apiKey: 'public' })], credentials: [] },
  'an inactive key': { providers: [provider('acme', { baseURL: base })], credentials: [entry('acme', 'invented-old', 'cred_old', false), entry('acme', 'invented-acme')] },
  'a sign-in': { providers: [provider('acme', { baseURL: base })], credentials: [login('acme')] },
  'a sign-in over the environment': { providers: [provider('acme', { baseURL: base })], credentials: [login('acme')], integrations: [envRow('acme')] },
  'a key no header carries': { providers: [provider('acme', { baseURL: base }), provider('beta', { baseURL: base })], credentials: [entry('acme', 'invented\nkey'), entry('beta', 'ключ')] },
  'no server': { providers: [provider('acme'), provider('beta', { baseURL: ' https://speech.example.com/v1 ' }), provider('gamma', { baseURL: 'nonsense' })], credentials: [entry('acme', 'a'), entry('beta', 'b'), entry('gamma', 'c')] },
  nobody: { providers: [], credentials: [] },
};
const voicesURL = 'GET https://speech.example.com/v1/audio/voices';
const voices: Record<string, Answer> = { [voicesURL]: { json: { voices: ['one', { id: 'two' }, { name: 'three' }] } } };
const sound = Buffer.from('ID3 invented sound').toString('base64');
const speechURL = 'POST https://speech.example.com/v1/audio/speech';
const speech: Record<string, Answer> = { [speechURL]: { base64: sound, headers: { 'content-type': 'audio/mpeg' } } };
const say = (more: Record<string, Json> = {}, target = '/api/tts/speak') => post(target, { text: 'Hello there', baseURL: base, ...more });
for (const [name, setup] of Object.entries(setups)) add(`providers, ${name}`, { core: coreOf(setup), world: { ...voices, ...speech }, steps: [
  get('/api/voice/key-providers'), get(`/api/voice/key-providers?baseURL=${encodeURIComponent(base)}`), post('/api/tts/voices', { baseURL: base, keyProvider: 'acme' }),
  post('/api/tts/voices/approval', { baseURL: base, keyProvider: 'acme', keyId: 'wrong' }), post('/api/tts/voices/approval', { baseURL: base, keyProvider: 'acme', keyId: '<key 0>' }), post('/api/tts/voices/approval', { baseURL: base, keyProvider: 'acme', keyId: '<key 0>' }),
  get(`/api/voice/key-providers?baseURL=${encodeURIComponent(base)}`), post('/api/tts/voices', { baseURL: base, keyProvider: 'acme' }), post('/api/tts/voices', { baseURL: base }), post('/api/tts/voices', { baseURL: base, keyProvider: '' }), post('/api/tts/voices', { baseURL: base, keyProvider: 'beta' }), say({ keyProvider: 'acme' }), say(), say({ keyProvider: 'acme', apiKey: 'typed-now' })] });
const approved = (key: string, entryID?: string) => ({ 'data/voice-keys.json': { openaiCompatibleOrigins: [], providerApprovals: [grant('acme', key, entryID)], identitySecret: secret } });
const acme = setups['a saved key'] as Setup;
for (const [name, files] of Object.entries({ 'for this key': approved('invented-acme', 'cred_acme'), 'for an older key': approved('invented-old', 'cred_acme'), 'for another login': approved('invented-acme', 'cred_old'), 'without a login': approved('invented-acme') }))
  add(`an approval ${name}`, { core: coreOf(acme), files, world: { ...voices, ...speech }, steps: [get(`/api/voice/key-providers?baseURL=${encodeURIComponent(base)}`), post('/api/tts/voices', { baseURL: base }), say(), say({ baseURL: 'https://speech.example.com:444/v1' }), post('/api/tts/voices/approval', { baseURL: base, keyProvider: 'acme', keyId: '<key 0>' })] });
for (const [name, core] of Object.entries({ 'no providers': { 'GET /api/provider': { status: 500, json: { error: 'x' } } }, 'no logins': { 'GET /api/credential': { status: 500, json: { error: 'x' } } }, 'no integrations': { 'GET /api/integration': { status: 500, json: { error: 'x' } } }, 'no plugins': { 'GET /api/plugin': { status: 500, json: { error: 'x' } } }, 'an odd list': { 'GET /api/provider': { json: { data: 'x' } } } }))
  add(`providers fail, ${name}`, { core: { ...coreOf(acme), ...core }, files: approved('invented-acme', 'cred_acme'), world: { ...voices, ...speech }, steps: [get('/api/voice/key-providers'), post('/api/tts/voices', { baseURL: base, keyProvider: 'acme' }), say({ keyProvider: 'acme' }), post('/api/tts/voices/approval', { baseURL: base, keyProvider: 'acme', keyId: 'x' }), get('/api/tts/status')] });
add('a saved key and its server', { files: { 'data/voice-keys.json': { openaiCompatible: 'invented-server', openaiCompatibleOrigins: [] } }, world: { ...voices, ...speech }, steps: [...state, post('/api/tts/voices', { baseURL: base }), post('/api/tts/voices/approval', { baseURL: base, keyId: 'x' }), post('/api/tts/voices/approval', { baseURL: base }), post('/api/tts/voices/approval', { baseURL: base, keyId: '<key 0>' }), post('/api/tts/voices/approval', { baseURL: base, keyId: '<key 0>' }), post('/api/tts/voices', { baseURL: base }), say(), say({ baseURL: 'https://host.docker.internal/v1' })] });
add('a refused saved key', { files: { 'data/voice-keys.json': { openaiCompatible: 'invented-server', openaiCompatibleOrigins: [] } }, world: { [voicesURL]: { status: 401 }, [speechURL]: { status: 401, json: { error: { message: 'Bad key' } } } }, steps: [post('/api/tts/voices', { baseURL: base }), say(), post('/api/tts/voices/approval', { baseURL: base, keyId: '<key 0>' }), post('/api/tts/voices', { baseURL: base }), say()] });

// --- addresses a person may type ---
const addresses: Json[] = ['', '  ', 7, null, {}, 'nonsense', 'speech.example.com', 'ftp://speech.example.com', 'https://user@speech.example.com/v1', 'https://:p@speech.example.com/v1', 'https://speech.example.com', 'https://speech.example.com/', 'https://speech.example.com/v1///', ' https://speech.example.com/v1?a=1#b ', 'HTTPS://SPEECH.example.com:443/V1', 'https://speech.example.com/a b', 'https://speech.example.com/a/../v1', 'http://[::1]:9/v1', 'http://127.0.0.1:9/v1', 'http://localhost:9', 'https://host.docker.internal/v1', 'http://0x7f.1:9/v1', 'https:speech.example.com/v1', 'https://nowhere.example/v1'];
for (const [i, baseURL] of addresses.entries()) add(`address ${i} ${JSON.stringify(baseURL)}`, { world: { ...voices, ...speech, 'GET https://speech.example.com/*': { json: { voices: ['any'] } }, 'POST https://speech.example.com/*': { base64: sound, headers: { 'content-type': 'audio/mpeg' } } }, steps: [post('/api/tts/voices', { baseURL }), say({ baseURL }), post('/api/tts/voices/approval', { baseURL, keyId: 'x' }), get(`/api/voice/key-providers?baseURL=${encodeURIComponent(String(baseURL))}`)] });
const paths: Json[] = ['', ' ', 7, '/speak', 'speak', '/v2/speak/', '/a//b', '/a/../b', '/a/%2e%2e/b', '/a/%2Fb', '/a b', '/a?b', '/a#b', 'https://x/y', '//x/y', 'a:b', '/a:b', '\\a', '/%', '/%zz', `/${'x'.repeat(1023)}`, `/${'x'.repeat(1024)}`, '/a\tb', '/мова', '/a%20b', '/a\u0000b', '/%61'];
for (const [i, endpointPath] of paths.entries()) add(`path ${i} ${JSON.stringify(endpointPath).slice(0, 40)}`, { world: { ...speech, 'POST https://speech.example.com/*': { base64: sound, headers: { 'content-type': 'audio/wav' } } }, steps: [say({ endpointPath }), post('/api/tts/speak', { text: 'x', endpointPath })] });

// --- lists of voices ---
const lists: Record<string, Answer> = { 'plain names': { json: { voices: ['a', ' b ', '', 'a', 7, null, { id: 'c' }, { id: 7, name: 'd' }, { name: 'e' }, { id: 'f', name: 'g' }, ['h']] } }, groups: { json: { data: [{ voices: ['a'] }, { voices: 'x' }, { voices: [{ id: 'b' }] }, 7] } }, 'both kinds': { json: { voices: [], data: [{ voices: ['a'] }] } }, 'voices that are not a list': { json: { voices: 'x', data: [{ voices: ['a'] }] } }, 'a bare list': { json: ['a'] }, 'not json': { text: 'hello' }, nothing: { text: '' }, many: { json: { voices: Array.from({ length: 1200 }, (_, i) => `v${i}`) } },
  'too much': { text: `{"voices":["${'x'.repeat(1_100_000)}"]}` }, 'a redirect to the list': { status: 307, headers: { location: 'https://host.docker.internal/v1/audio/voices' } }, 'a redirect elsewhere': { status: 302, headers: { location: '/login' } }, 'a redirect to the list beside': { status: 308, headers: { location: '/v2/audio/voices/' } }, 'a redirect to nowhere': { status: 302 }, 'a broken line': { drop: true }, 'the key itself': { json: { voices: ['invented-acme'] } }, 'a name with the key': { json: { voices: ['x invented-acme x'] } },
  ...Object.fromEntries([201, 204, 400, 401, 403, 404, 405, 410, 418, 422, 429, 500, 501, 503].map((status) => [`status ${status}`, { status, json: { voices: ['a'] } }])) };
for (const [name, answer] of Object.entries(lists)) add(`voices, ${name}`, { core: coreOf(acme), files: approved('invented-acme', 'cred_acme'), world: { [voicesURL]: answer }, steps: [post('/api/tts/voices', { baseURL: base, keyProvider: '' }), post('/api/tts/voices', { baseURL: base })] });
add('voices, slow', { world: { [voicesURL]: { wait: 6000, json: { voices: [] } } }, steps: [post('/api/tts/voices', { baseURL: base })] });

// --- speech of a provider ---
const answers: Record<string, Answer> = { 'no type': { base64: sound }, 'an odd type': { base64: sound, headers: { 'content-type': 'Audio/X-WAV; rate=1' } }, 'a page': { text: '<p>no</p>', headers: { 'content-type': 'text/html' } }, 'nothing at all': { text: '', headers: { 'content-type': 'audio/mpeg' } }, 'the key inside': { text: 'invented-acme', headers: { 'content-type': 'audio/mpeg' } }, 'a broken line': { drop: true }, 'a redirect': { status: 302, headers: { location: 'https://host.docker.internal/x' } },
  'an error with words': { status: 400, json: { error: { message: 'Voice nova does not exist' } } }, 'an error as text': { status: 400, text: 'plain words' }, 'an error as a string': { status: 400, json: { error: 'just text' } }, 'an error as an object': { status: 400, json: { error: { code: 7 } } }, 'an error at the top': { status: 400, json: { message: 'at the top' } }, 'an empty error': { status: 400 }, 'a list of errors': { status: 422, json: [{ msg: 'x' }] }, 'an error with a number': { status: 400, json: { error: { message: 7 } } }, 'an error with nothing': { status: 400, json: { error: null } }, 'an error with the key': { status: 401, json: { error: { message: 'Incorrect API key provided: invented-acme' } } },
  ...Object.fromEntries([201, 401, 403, 404, 408, 409, 413, 429, 500, 503].map((status) => [`status ${status}`, { status, json: { error: { message: `Status ${status}` } }, headers: { 'retry-after-ms': '20' } }])) };
for (const [name, answer] of Object.entries(answers)) add(`speech, ${name}`, { core: coreOf(acme), files: approved('invented-acme', 'cred_acme'), world: { [speechURL]: answer }, steps: [say({ keyProvider: '', apiKey: 'typed-now' }), say()] });
add('speech after two failures', { world: { [speechURL]: [{ status: 500, headers: { 'retry-after': '0' } }, { status: 429, headers: { 'retry-after-ms': '10' } }, speech[speechURL] as Answer] }, steps: [say()] });
add('speech the server will not repeat', { world: { [speechURL]: [{ status: 500, headers: { 'x-should-retry': 'false' } }, speech[speechURL] as Answer] }, steps: [say()] });
add('speech the server will repeat', { world: { [speechURL]: [{ status: 400, headers: { 'x-should-retry': 'true', 'retry-after-ms': '10' } }, speech[speechURL] as Answer] }, steps: [say()] });
const bodies: Record<string, Json>[] = [{}, { text: '  Hi \n' }, { text: '' }, { text: 7 }, { text: ' \ufeff ' }, { voice: 'coral' }, { voice: '' }, { voice: 7 }, { model: 'tts-1' }, { model: '' }, { speed: 2 }, { speed: 0 }, { speed: '1' }, { speed: 1e21 }, { speed: 0.1 }, { instructions: 'Softly' }, { instructions: '' }, { apiKey: ' typed ' }, { apiKey: '  ' }, { apiKey: 'з ключем' }, { more: 1 }, { text: 'Їжак "і" \\ 😀 \u2028 </x>' }, { text: 'a\u0000b' }, { text: 'x'.repeat(5000) }];
for (const [i, body] of bodies.entries()) add(`speech body ${i}`, { world: speech, steps: [say(body)] });
const openai: Record<string, Answer> = { 'POST https://api.openai.com/v1/audio/speech': { base64: sound, headers: { 'content-type': 'audio/mpeg' } } };
for (const [name, credentials, file] of [['a saved key', [], { openai: 'invented-openai' }], ['nothing', [], null], ['a sign-in', [login('openai')], null], ['a key of OpenCode', [entry('openai', 'invented-key')], null], ['codex', [login('codex')], null], ['chatgpt', [login('chatgpt')], null], ['an inactive sign-in', [login('openai', false)], null], ['a key before a sign-in', [entry('openai', 'k'), login('codex')], null]] as [string, Json[], Json][])
  add(`OpenAI, ${name}`, { core: coreOf({ providers: [], credentials }), files: { 'data/voice-keys.json': file }, world: openai, steps: [get('/api/tts/status'), post('/api/tts/speak', { text: 'Hello', instructions: 'Softly', voice: 'ash' }), post('/api/tts/speak', { text: 'Hello', apiKey: 'typed-now' })] });

// --- voices of OpenCode ---
const made = (id: string, type: string, more: Record<string, Json> = {}) => ({ id, modelID: id, providerID: 'acme', name: id.toUpperCase(), enabled: true, status: 'active', type, ...more });
const models = [made('gpt-4o-mini-tts', 'speech'), made('tts-1-hd', 'speech'), made('gemini-3-flash-preview-tts', 'speech', { providerID: 'beta' }), made('other', 'speech'), made('x/tts-1', 'speech', { name: 'їжак' }), made('tts-10', 'speech', { name: 'Éa' }), made('gpt-4o-tts-x', 'speech', { name: 'ea' }), made('off', 'speech', { enabled: false }), made('whisper-1', 'transcription'), made('scribe', 'transcription', { providerID: 'nobody', name: 'a b' }), made('chat', 'chat')];
const catalog = { 'GET /api/model': list(models), 'GET /api/provider': list([provider('acme'), provider('beta')]) };
add('OpenCode models', { core: catalog, steps: [get('/api/voice/opencode/models')] });
for (const [name, core] of Object.entries({ 'no models': { 'GET /api/model': { status: 500, json: {} } }, 'no providers': { 'GET /api/provider': { status: 500, json: {} } }, 'no plugins': { 'GET /api/plugin': { status: 404, json: {} } } })) add(`OpenCode models, ${name}`, { core: { ...catalog, ...core }, steps: [get('/api/voice/opencode/models')] });
const speak = 'POST /api/experimental/generate/speech';
const wrong = (tag: string, message: string, status = 400) => ({ status, json: { _tag: tag, message } });
const pcm = Buffer.alloc(400, 7).toString('base64');
const spoken: Record<string, Json> = { mp3: { base64: sound }, wav: { base64: Buffer.from('RIFF0000WAVE').toString('base64') }, ogg: { base64: Buffer.from('OggSx').toString('base64') }, flac: { base64: Buffer.from('fLaCx').toString('base64') }, aac: { base64: 'fvFQ' }, 'aac frame': { base64: '//FQgA==' }, 'mpeg frame': { base64: '//uQxAA=' }, mp4: { base64: Buffer.from('0000ftypM4A ').toString('base64') }, webm: { base64: 'GkXfowE=' }, nothing: { base64: '' }, 'unknown sound': { base64: pcm }, short: { base64: 'AQ==' },
  'raw only': [wrong('InvalidRequestError', 'Gemini speech only accepts raw PCM as an explicit format'), { base64: pcm }] as unknown as Json, 'raw only, odd': [wrong('InvalidRequestError', 'x only accepts raw PCM as an explicit format'), { base64: Buffer.alloc(401, 7).toString('base64') }] as unknown as Json, 'raw only twice': wrong('InvalidRequestError', 'x only accepts raw PCM as an explicit format'),
  'no model for a moment': [wrong('ModelNotFoundError', 'x', 404), { base64: sound }] as unknown as Json, 'no model': wrong('ModelNotFoundError', 'x', 404), unsupported: wrong('UnsupportedModelError', 'Model cannot speak'), invalid: wrong('InvalidRequestError', 'Bad voice'), unavailable: wrong('ServiceUnavailableError', 'Later', 503), provider: wrong('ProviderRequestError', 'Key refused', 502), 'an unreadable stream': wrong('ProviderRequestError', 'acme sent an invalid stream event', 502), 'another error': wrong('SomethingError', 'Odd', 500), 'an error without words': { status: 500, json: {} }, 'an error that is text': { status: 500, json: 'x' } };
for (const [name, answer] of Object.entries(spoken)) add(`OpenCode speech, ${name}`, { core: { [speak]: answer as never }, steps: [post('/api/voice/opencode/speech', { text: ' Hello ', model: 'acme/tts/one', voice: ' nova ' })] });
add('OpenCode speech, other bodies', { core: { [speak]: { base64: sound } }, steps: [{ text: '' }, { text: 'x' }, { text: 'x', model: 'acme' }, { text: 'x', model: '/a' }, { text: 'x', model: 'a/' }, { text: 'x', model: ' a/b ' }, { text: 'x', model: 7 }, { text: 'x', model: 'a/b', voice: '' }, { text: 'x', model: 'a/b', voice: 7 }, { text: 7, model: 'a/b' }].map((body) => post('/api/voice/opencode/speech', body as Json)) });

// --- the system voice, which only a Mac has ---
add('the system voice', { steps: [get('/api/tts/say/status'), ...[{}, { text: '' }, { text: ' ' }, { text: 'x' }, { text: 'x', language: 'auto' }, { text: 'x', rate: 'fast' }, { text: 7 }].map((body) => post('/api/tts/say/speak', body as Json))] });

// --- local models ---
const status = get('/api/dictation/status');
const ids = ['parakeet-tdt-0.6b-v2-int8', 'parakeet-tdt-0.6b-v3-int8', 'parakeet-ultra-int8', 'parakeet-uk-v3-int8', 'whisper-large-v3-turbo-int8', 'qwen3-asr-0.6b-int8', 'whisper-tiny-int8'];
add('status', { steps: [status, ...['provider=openai-compatible', 'provider=local', 'provider=opencode', 'provider=x', 'provider=openai-compatible&provider=local', ...ids.map((id) => `localModel=${id}`), 'localModel=x', 'localModel=kokoro-v1_0', 'localModel=', 'a=b', 'provider[]=openai-compatible'].map((query) => get(`/api/dictation/status?${query}`))] });
const model = (dir: string, names: string[], content = 'x') => Object.fromEntries(names.map((name) => [`data/speech-models/${dir}/${name}`, content]));
const nemo = ['encoder.int8.onnx', 'decoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt'];
const sets: Record<string, Record<string, Json>> = {
  'v2': model('sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8', nemo), 'v3': model('sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8', nemo), 'v3 and ultra': { ...model('sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8', nemo), ...model('sherpa-onnx-nemo-parakeet-ultra-int8-2026-12-09', nemo) }, 'the older ultra': model('sherpa-onnx-nemo-parakeet-ultra-int8', nemo), 'part of v2': model('sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8', nemo.slice(1)), 'an empty file in v2': { ...model('sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8', nemo), 'data/speech-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8/tokens.txt': '' },
  'tiny and turbo': { ...model('sherpa-onnx-whisper-tiny', ['tiny-encoder.int8.onnx', 'tiny-decoder.int8.onnx', 'tiny-tokens.txt']), ...model('sherpa-onnx-whisper-turbo', ['turbo-encoder.int8.onnx', 'turbo-decoder.int8.onnx', 'turbo-tokens.txt']) }, qwen: { ...model('sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25', ['conv_frontend.onnx', 'encoder.int8.onnx', 'decoder.int8.onnx', 'tokenizer/vocab.json']) },
  uk: model('sherpa-onnx-parakeet-uk-v3-int8-8edc8db7', nemo), 'old voices': { ...model('vits-piper-uk_UA-lada-x_low', ['uk_UA-lada-x_low.onnx', 'tokens.txt', 'espeak-ng-data/phondata']), ...model('kokoro-en-v0_19', ['model.onnx', 'voices.bin', 'tokens.txt', 'espeak-ng-data/phondata']), ...model('kokoro-multi-lang-v1_1', ['model.onnx', 'voices.bin', 'tokens.txt', 'espeak-ng-data/phondata', 'lexicon-us-en.txt', 'lexicon-zh.txt']) },
};
for (const [name, files] of Object.entries(sets)) add(`models on disk, ${name}`, { files, steps: [status, get('/api/dictation/status?localModel=parakeet-uk-v3-int8'), get('/api/dictation/status?provider=openai-compatible'), ...ids.map((id): Step => ({ method: 'DELETE', target: `/api/dictation/models/${id}` })), ...['kokoro-v1_0', 'kokoro-en-v0_19', 'kokoro-multi-lang-v1_1', 'piper-uk_UA-lada-x_low', 'holos-uk-v1', 'supertonic-3', 'qwen3-tts-0.6b', 'x', '__proto__'].map((id): Step => ({ method: 'DELETE', target: `/api/dictation/models/${id}` })), status] });
// A download is refused or done whenever the machine gets to it.
const finished = { while: ['/api/dictation/status', '"downloading":true'] as [string, string] };
const load = (id: string, body: Json = {}) => post(`/api/dictation/models/${id}/download`, body, finished);
const lost = (id: string, world: Record<string, Answer | Answer[]> = {}, name = '') => add(`download ${id}${name}`, { world, steps: [load(id), status, load(id), status, { method: 'DELETE', target: `/api/dictation/models/${id}` }, status] });
for (const id of [...ids, 'kokoro-v1_0', 'kokoro-en-v0_19', 'kokoro-multi-lang-v1_1', 'holos-uk-v1', 'qwen3-tts-0.6b', 'piper-uk_UA-lada-x_low', 'piper-uk_UA-tetiana-high', 'piper-uk_UA-mykyta-high', 'piper-uk_UA-oleksa-high', 'piper-de_DE-thorsten-medium', 'piper-sv_SE-nst-medium', 'x', '__proto__']) lost(id);
add('download supertonic-3', { steps: [load('supertonic-3'), load('supertonic-3', { acceptedLicense: 'x' }), load('supertonic-3', { acceptedLicense: 'OpenRAIL-M-2022-08-18' }), status] });
const releases = 'https://github.com/k2-fsa/sherpa-onnx/releases/download';
const tar = (dir: string, names: string[]) => {
  const made = Bun.spawnSync(['bash', '-c', 'set -e; d=$(mktemp -d); cd "$d"; mkdir "$1"; for n in "${@:2}"; do mkdir -p "$1/$(dirname "$n")"; echo "invented $n" > "$1/$n"; done; find . -exec touch -d @1700000000 {} +; tar cj --sort=name --owner=0 --group=0 --numeric-owner "$1"; cd /; rm -rf -- "${d:?}"', '-', dir, ...names]);
  return Buffer.from(made.stdout).toString('base64');
};
const v2 = 'parakeet-tdt-0.6b-v2-int8';
const v2dir = 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8';
const v2url = `GET ${releases}/asr-models/${v2dir}.tar.bz2`;
const packed = tar(v2dir, nemo);
lost(v2, { [v2url]: { base64: packed } }, ', good');
lost(v2, { [v2url]: { status: 302, headers: { location: 'https://huggingface.co/moved.tar.bz2' } }, 'GET https://huggingface.co/moved.tar.bz2': { base64: packed } }, ', moved');
lost(v2, { [v2url]: { base64: tar(v2dir, nemo.slice(1)) } }, ', a file is missing');
lost(v2, { [v2url]: { base64: tar('other', nemo) } }, ', another folder');
lost(v2, { [v2url]: { text: 'not an archive' } }, ', not an archive');
lost(v2, { [v2url]: { text: '' } }, ', nothing in it');
lost(v2, { [v2url]: { drop: true } }, ', a broken line');
lost(v2, { [v2url]: { status: 503, text: 'x' } }, ', status 503');
lost(v2, { [v2url]: { status: 204 } }, ', no content');
lost('parakeet-ultra-int8', { 'GET https://github.com/*': { base64: packed } }, ', a wrong checksum');
lost('whisper-tiny-int8', { [`GET ${releases}/asr-models/sherpa-onnx-whisper-tiny.tar.bz2`]: { base64: tar('sherpa-onnx-whisper-tiny', ['tiny-encoder.int8.onnx', 'tiny-decoder.int8.onnx', 'tiny-tokens.txt']) } }, ', good');
lost('kokoro-v1_0', { 'GET https://raw.githubusercontent.com/*': { text: 'x' }, 'GET https://huggingface.co/*': { text: 'x' } }, ', a wrong checksum');
lost('holos-uk-v1', { 'GET https://raw.githubusercontent.com/*': { text: 'x' }, 'GET https://huggingface.co/*': { text: 'x' }, 'GET https://github.com/*': { text: 'x' }, 'GET https://files.pythonhosted.org/*': { text: 'x' } }, ', a wrong checksum');
lost('piper-uk_UA-tetiana-high', { 'GET https://huggingface.co/*': { text: '{}' } }, ', a wrong checksum');
add('a download under way', { world: { [v2url]: { wait: 2500, base64: packed } }, steps: [post(`/api/dictation/models/${v2}/download`, {}), status, get(`/api/dictation/status?localModel=${v2}`), { method: 'DELETE', target: `/api/dictation/models/${v2}` }, post(`/api/dictation/models/${v2}/download`, {}, { settle: 3200 }), status] });

// --- local speech without its model ---
const local = (body: Json): Step => post('/api/dictation/tts/speak', body);
const texts: Json[] = [{}, { text: ' ' }, { text: 7 }, { text: 'Hello' }, { text: 'Hello', model: 'x' }, { text: 'Hello', model: 'supertonic-3' }, { text: 'Hello', model: 'qwen3-tts-0.6b' }, { text: 'Hallo', model: 'piper-de_DE-thorsten-medium' }, { text: 'Привіт, як справи сьогодні? Їжак.', language: 'auto' }, { text: 'Guten Tag, wie geht es Ihnen heute? Ich bin müde und möchte schlafen.', language: 'auto' }, { text: 'שלום לכולם', language: 'auto' }, { text: 'Hello', language: 'auto', languageSample: 'Добрий день, сьогодні гарна погода, їдьмо!' },
  { text: 'Hello', language: 'auto', languageVoices: [{ language: 'en', model: 'supertonic-3', speakerId: 1 }] }, { text: 'Hello', language: 'auto', languageVoices: [{ language: 'en', model: 'kokoro-v1_0', speakerId: 47 }] }, { text: 'Hello', language: 'auto', languageVoices: 'x' }, { text: 'a\u0000b' }, { text: 'x'.repeat(5000) }];
for (const [i, body] of texts.entries()) add(`local speech ${i} without its model`, { steps: [{ ...local(body), ...finished }, local(body)] });

// --- dictation ---
const rate = (hz = 16000) => `audio/pcm;rate=${hz};bits=16`;
const tone = (seconds: number, loud = 8000, hz = 16000) => { const data = Buffer.alloc(Math.round(seconds * hz) * 2); for (let i = 0; i < data.length / 2; i += 1) data.writeInt16LE(Math.round(loud * Math.sin(i * 0.17) * (1 + Math.sin(i * 0.0031)) / 2), i * 2); return data; };
const quiet = (seconds: number, hz = 16000) => Buffer.alloc(Math.round(seconds * hz) * 2);
const chunk = (seq: Json, data: Buffer, id: Json = 'one'): Talk => ({ say: { type: 'chunk', dictationId: id, seq, audio: data.toString('base64') } });
const start = (options: Json = undefined as never, format: Json = rate(), id: Json = 'one'): Talk => ({ say: { type: 'start', dictationId: id, format, ...(options === undefined ? {} : { options }) }, until: '"(ack|error|final)"' });
const finish = (finalSeq: Json, id: Json = 'one'): Talk => ({ say: { type: 'finish', dictationId: id, finalSeq } });
const end: Talk = { until: '"(final|error)"', seconds: 15 };
const hear = 'POST https://speech.example.com/v1/audio/transcriptions';
const remote = (more: Record<string, Json> = {}) => ({ provider: 'openai-compatible', openaiCompatible: { baseUrl: base, model: 'whisper-1', apiKey: 'typed-now', ...more } });
const heardWorld: Record<string, Answer> = { [hear]: { json: { text: ' Hello there ' } } };
add('dictation words', { steps: [ws([{ until: 'ready' }, { say: { type: 'ping' }, until: 'pong' }, { text: 'nonsense' }, { text: '[]' }, { text: '7' }, { text: 'null' }, { bytes: 'AAAA' }, { say: { type: 'unknown' } }, { say: { type: 'start' } }, { say: { type: 'start', dictationId: 7, format: 'x' } }, { say: { type: 'start', dictationId: 'x' } }, { say: { type: 'chunk', dictationId: 'x', seq: 0 } }, { say: { type: 'finish', dictationId: 'x' } }, { say: { type: 'finish', dictationId: 'x', finalSeq: '1' } }, chunk(0, tone(0.1), 'none'), finish(0, 'none'), finish(-1, ''), { say: { type: 'cancel', dictationId: 'x' } }, { say: { type: 'cancel' } }, { say: { type: 'ping' } }, { pause: 200 }])] });
add('dictation closes', { steps: [ws([{ until: 'ready' }, { close: 1000 }, { pause: 100 }]), ws([{ until: 'ready' }, { text: 'x'.repeat(525_000), pause: 300 }])] });
const talked = [chunk(0, tone(0.3)), chunk(1, tone(0.3)), finish(1), end];
add('dictation with a server', { world: heardWorld, steps: [ws([start(remote()), ...talked])] });
for (const [name, options] of Object.entries({ 'no address': { baseUrl: '' }, 'an odd address': { baseUrl: 'ftp://x' }, 'a number as address': { baseUrl: 7 }, 'no model': { model: '' }, 'a number as model': { model: 7 }, 'an odd path': { endpointPath: '/a b' }, 'a path': { endpointPath: '/hear' }, 'words of the person': { prompt: '  Names: Oles ' }, 'a number as words': { prompt: 7 }, 'no key': { apiKey: '' }, 'a number as key': { apiKey: 7 } }) as [string, Record<string, Json>][])
  add(`dictation with a server, ${name}`, { world: { ...heardWorld, 'POST https://speech.example.com/v1/hear': { json: { text: 'Path' } } }, steps: [ws([start({ ...remote(options), language: 'uk' }), ...talked])] });
add('dictation with a server, no settings', { steps: [ws([start({ provider: 'openai-compatible' }), ...talked])] });
add('dictation with the saved key', { files: { 'data/voice-keys.json': { stt: 'invented-stt' } }, world: heardWorld, steps: [ws([start(remote({ apiKey: '' })), ...talked])] });
add('dictation with the key of a provider', { core: coreOf(acme), files: approved('invented-acme', 'cred_acme'), world: heardWorld, steps: [ws([start(remote({ apiKey: '', keyProvider: 'acme' })), ...talked]), ws([start(remote({ apiKey: '', keyProvider: 'acme' }), rate(), 'two'), chunk(0, tone(0.3), 'two'), finish(0, 'two'), end])] });
for (const [name, answer] of Object.entries({ 'no text': { json: {} }, 'text that is a number': { json: { text: 7 } }, 'plain words': { text: 'plain' }, 'nothing': { text: '' }, 'an error': { status: 400, json: { error: { message: 'Bad audio' } } }, 'a refusal': { status: 401, json: { error: { message: 'Bad key invented-acme' } } }, 'the key': { json: { text: 'invented-acme' } }, 'a broken line': { drop: true }, 'a redirect': { status: 302, headers: { location: 'https://host.docker.internal/x' } }, 'an error of the server': { status: 500, headers: { 'retry-after-ms': '10' }, json: { error: { message: 'Down' } } } }) as [string, Answer][])
  for (const who of [{ apiKey: 'typed-now' }, { apiKey: '', keyProvider: 'acme' }]) add(`dictation hears ${name}, ${who.apiKey ? 'typed key' : 'key of a provider'}`, { core: coreOf(acme), files: approved('invented-acme', 'cred_acme'), world: { [hear]: answer }, steps: [ws([start(remote(who)), ...talked])] });
const told = 'POST /api/experimental/generate/transcription';
for (const [name, answer, options] of [['good', { json: { text: ' Hello there ' } }, {}], ['with words', { json: { text: 'x' } }, { prompt: ' Names ' }], ['no model', { json: { text: 'x' } }, { model: 'x' }], ['invalid', wrong('InvalidRequestError', 'Too short'), {}], ['a stream', wrong('ProviderRequestError', 'acme sent an invalid stream event', 502), {}], ['nobody', wrong('ModelNotFoundError', 'x', 404), {}]] as [string, never, Record<string, Json>][])
  add(`dictation with OpenCode, ${name}`, { core: { [told]: answer }, steps: [ws([start({ provider: 'opencode', opencode: { model: 'acme/whisper-1', ...options }, language: ' uk ' }), ...talked])] });
add('dictation with OpenCode, no settings', { steps: [ws([start({ provider: 'opencode' }), ...talked])] });

// The order of the pieces, what is silent, what arrives twice.
const play = (name: string, talk: Talk[], world: Record<string, Answer | Answer[]> = heardWorld) => add(`pieces, ${name}`, { world, steps: [ws([start(remote()), ...talk])] });
play('out of order', [chunk(2, tone(0.1)), chunk(0, tone(0.2)), chunk(1, tone(0.3)), finish(2), end]);
play('twice', [chunk(0, tone(0.1)), chunk(0, tone(0.2)), chunk(1, tone(0.3)), chunk(1, tone(0.1)), finish(1), end]);
play('missing for a while', [chunk(0, tone(0.1)), finish(2), { pause: 100 }, chunk(2, tone(0.1)), chunk(1, tone(0.1)), end]);
play('silent', [chunk(0, quiet(0.5)), finish(0), end]);
play('nearly silent', [chunk(0, tone(0.5, 290)), finish(0), end]);
play('just loud enough', [chunk(0, tone(0.5, 330)), finish(0), end]);
play('odd length', [chunk(0, tone(0.1).subarray(0, 1001)), chunk(1, tone(0.1).subarray(0, 1)), finish(1), end]);
play('empty and broken', [chunk(0, Buffer.alloc(0)), { say: { type: 'chunk', dictationId: 'one', seq: 1, audio: '!!!not base64' } }, { say: { type: 'chunk', dictationId: 'one', seq: 2, audio: `${tone(0.2).toString('base64').slice(0, 401)}\n ` } }, { say: { type: 'chunk', dictationId: 'one', seq: 3, audio: tone(0.2).toString('base64url') } }, finish(3), end]);
play('odd numbers', [chunk(0.5, tone(0.1)), chunk(-1, tone(0.1)), chunk('0', tone(0.1)), chunk(0, tone(0.2)), finish(0.5), { pause: 100 }, chunk(1, tone(0.1)), end]);
play('nothing but the end', [finish(0), end]);
play('the end of nothing', [finish(-1), end]);
play('the end twice', [chunk(0, tone(0.2)), finish(1), finish(0), chunk(1, tone(0.2)), finish(1), end, { pause: 200 }]);
play('more after the end', [chunk(0, tone(0.2)), finish(0), chunk(1, tone(0.2)), end, chunk(2, tone(0.1)), { pause: 100 }], { [hear]: { wait: 400, json: { text: 'Slow' } } });
play('cancelled', [chunk(0, tone(0.2)), { say: { type: 'cancel', dictationId: 'one' } }, finish(0), { pause: 200 }]);
play('far ahead', [chunk(900, tone(0.1)), chunk(0, tone(0.1)), finish(0), end]);
for (const hz of [8000, 11025, 22050, 24000, 44100, 48000]) add(`pieces at ${hz}`, { world: heardWorld, steps: [ws([start(remote(), rate(hz)), chunk(0, tone(0.11, 9000, hz)), chunk(1, tone(0.07, 12000, hz)), chunk(2, tone(0.001, 12000, hz)), finish(2), end])] });
for (const format of ['', 'audio/pcm', 'RATE = 8000', 'x;rate=0', 'x;rate=8000x', 'audio/webm', 'a rate=16000,b']) add(`pieces as ${JSON.stringify(format)}`, { world: heardWorld, steps: [ws([start(remote(), format), chunk(0, tone(0.2)), finish(0), end])] });
// Long speech is cut at a pause after a minute, and after two without one.
const long = (parts: [number, number][]) => { const all = Buffer.concat(parts.map(([seconds, loud]) => (loud ? tone(seconds, loud) : quiet(seconds)))); const size = 32_000 * 4; return Array.from({ length: Math.ceil(all.length / size) }, (_, i) => chunk(i, all.subarray(i * size, (i + 1) * size))); };
const cut = (name: string, parts: [number, number][]) => { const talk = long(parts); play(`long, ${name}`, [...talk, finish(talk.length - 1), { ...end, seconds: 30 }], { [hear]: [{ json: { text: 'First' } }, { json: { text: 'second' } }, { json: { text: 'third' } }] }); };
cut('with a pause', [[61, 9000], [0.6, 0], [5, 9000]]);
cut('with a pause too soon', [[50, 9000], [0.6, 0], [30, 9000]]);
cut('without a pause', [[125, 9000]]);
cut('with quiet in the middle', [[30, 9000], [70, 0], [10, 9000]]);
cut('with a murmur', [[62, 9000], [0.5, 120], [3, 9000], [62, 6000], [0.4, 60], [2, 9000]]);
// Coming back, two windows, and the same name again.
const slow = { [hear]: { wait: 700, json: { text: 'Late words' } } };
add('coming back', { world: heardWorld, steps: [ws([start(remote()), chunk(0, tone(0.2)), { until: '"ackSeq":0' }, { drop: true }, { pause: 100 }, { ...start(remote()), line: 1 }, { ...chunk(1, tone(0.2)), line: 1 }, { ...finish(1), line: 1 }, { ...end, line: 1 }])] });
add('coming back for the words', { world: slow, steps: [ws([start(remote()), chunk(0, tone(0.2)), finish(0), { until: 'finish_accepted' }, { drop: true }, { pause: 1200 }, { ...start(remote()), line: 1 }, { ...end, line: 1 }, { ...start(remote()), line: 1, pause: 100 }])] });
add('coming back with other settings', { world: heardWorld, steps: [ws([start(remote()), chunk(0, tone(0.2)), { until: '"ackSeq":0' }, { ...start({ ...remote(), language: 'en' }), pause: 100 }, chunk(0, tone(0.3)), finish(0), end])] });
add('coming back at another rate', { world: heardWorld, steps: [ws([start(remote()), chunk(0, tone(0.2)), { until: '"ackSeq":0' }, { ...start(remote(), rate(8000)), pause: 100 }, chunk(0, tone(0.3)), finish(0), end])] });
add('two at once', { world: heardWorld, steps: [ws([start(remote()), { ...start(remote(), rate(), 'two'), until: '"ack","dictationId":"two"' }, chunk(0, tone(0.2)), chunk(0, tone(0.3), 'two'), finish(0), { until: '"final","dictationId":"one"' }, finish(0, 'two'), { until: '"final","dictationId":"two"' }])] });
add('another window goes on', { world: heardWorld, steps: [ws([start(remote()), chunk(0, tone(0.2)), { until: '"ackSeq":0' }, { ...chunk(1, tone(0.1)), line: 1, pause: 150 }, { ...start(remote()), line: 1 }, { ...chunk(2, tone(0.1)), line: 1, pause: 100 }, finish(2), { ...end, line: 1 }])] });
add('many at once', { world: heardWorld, steps: [ws([...Array.from({ length: 20 }, (_, i) => start(remote(), rate(), `n${i}`)), { pause: 200 }, ...Array.from({ length: 20 }, (_, i): Talk => ({ say: { type: 'cancel', dictationId: `n${i}` } }))])] });
add('a long name', { world: heardWorld, steps: [ws([start(remote(), rate(), 'я'.repeat(300)), chunk(0, tone(0.2), 'я'.repeat(300)), finish(0, 'я'.repeat(300)), end])] });
// The words may be corrected by the small model.
const small = 'POST /api/experimental/generate/text';
const title = { 'GET /api/agent/title': { json: { location, data: { id: 'title', model: { providerID: 'stub', id: 'alpha' } } } }, 'GET /api/model': list([{ id: 'alpha', modelID: 'alpha', providerID: 'stub', name: 'Alpha', enabled: true, status: 'active', cost: [{ input: 1, output: 2, cache: { read: 0, write: 0 } }], limit: { context: 1000, output: 100 }, capabilities: { tools: true, input: ['text'], output: ['text'] }, variants: [], time: { released: 0 } }]), 'GET /api/provider': list([provider('stub')]) };
for (const [name, answer] of Object.entries({ good: { json: { data: { text: ' Hello, there! ' } } }, 'too long': { json: { data: { text: 'x'.repeat(40) } } }, 'too short': { json: { data: { text: 'Hi' } } }, empty: { json: { data: { text: '' } } }, 'an error': { status: 500, json: {} } }))
  add(`corrected, ${name}`, { skip: '^GET /api/model$', core: { ...title, [small]: answer }, world: heardWorld, steps: [ws([start({ ...remote(), correct: true, language: 'en' }), ...talked])] });
// Without a model the local dictation starts to fetch it. A failure is told once, so each scene begins anew.
const drop = (id: string): Step => ({ method: 'DELETE', target: `/api/dictation/models/${id}` });
add('local dictation without a model', { steps: [drop(v2), ws([start({ provider: 'local', localModel: v2 }), { pause: 500 }, start({ provider: 'local', localModel: v2 }), { pause: 500 }, chunk(0, tone(0.2)), { pause: 100 }]), status] });
add('local dictation by itself', { steps: [drop('parakeet-ultra-int8'), ws([start(), { pause: 400 }, start({}), { pause: 200 }, start('x'), { pause: 900 }]), status] });
add('local dictation fetches', { world: { [v2url]: { base64: packed } }, steps: [ws([start({ localModel: v2 }), { pause: 900 }]), status, { method: 'DELETE', target: `/api/dictation/models/${v2}` }] });
// Files with the right names and the wrong content.
const aloud = (model: string): Step => post('/api/dictation/tts/speak', { text: 'Hello', model });
const broken = { provider: 'local', localModel: v2 };
add('a broken model', { files: sets.v2, steps: [ws([start(broken), { until: 'error', seconds: 30 }, { pause: 200 }]), status] });
add('a broken voice', { files: sets['old voices'], steps: [aloud('kokoro-en-v0_19'), aloud('kokoro-multi-lang-v1_1'), aloud('piper-uk_UA-lada-x_low'), status] });
// An address the router itself refuses, and an id with a slash.
add('odd addresses', { steps: [get('/api/dictation/status?localModel=%'), { method: 'DELETE', target: '/api/dictation/models/..%2Fx' }] });
if (process.env.MODELS) {
  const real = { [`data/speech-models/${v2dir}`]: '-> /models' };
  const wav = Buffer.from(await Bun.file(`${process.env.MODELS}/test_wavs/0.wav`).arrayBuffer());
  const at = wav.indexOf('data') + 8;
  const voice = wav.subarray(at);
  const hz = wav.readUInt32LE(24);
  const pieces = Array.from({ length: Math.ceil(voice.length / 32_000) }, (_, i) => chunk(i, voice.subarray(i * 32_000, (i + 1) * 32_000)));
  add('real: a recording', { files: real, steps: [get(`/api/dictation/status?localModel=${v2}`), ws([start({ provider: 'local', localModel: v2 }, rate(hz)), ...pieces, finish(pieces.length - 1), { ...end, seconds: 60 }])] });
}
void createHash;
const daily = process.env.RUN === 'daily';
export default daily ? out.filter((scene) => !/^(real|bodies of|voices, slow|odd addresses|a broken (model|voice)|speech, nothing at all|pieces, long|providers fail, an odd list)/.test(scene.name)) : out;

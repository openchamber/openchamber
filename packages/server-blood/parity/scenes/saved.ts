// The three logins this server keeps itself: reading, saving, checking, importing and removing them.
import type { Json } from '../model.ts';
import type { Answer, Scene, Step } from '../scenes.ts';
import { book, credentials, noFiles, own, refusals } from './providers.ts';

const out: Scene[] = [];
const at = (id: string, tail = '') => `/api/quota/credentials/${id}${tail}`;
const look = (id: string): Step[] => [{ target: at(id) }, { target: '/api/quota/providers' }];
const logins: Record<string, { file: string; good: Record<string, Json>; odd: Json[] }> = {
  'exe-dev': { file: 'data/quota/exe-dev.json', good: { usageToken: 'invented-exe-token' }, odd: [{ usageToken: '' }, { usageToken: '  ' }, { usageToken: 'a\nb' }, { usageToken: 7 }, { token: 'x' }] },
  zenmux: { file: 'data/quota/zenmux.json', good: { platformApiKey: 'invented-key' }, odd: [{ platformApiKey: '' }, { platformApiKey: ' \t' }, { platformApiKey: 'a\r' }, { platformApiKey: null }] },
  cursor: { file: 'data/quota/cursor.json', good: { accessToken: 'header.eyJzdWIiOiJhdXRoMHx1c2VyX3Rlc3QiLCJleHAiOjQxMDI0NDQ4MDB9.signature', refreshToken: 'invented-refresh' }, odd: [{ accessToken: '', refreshToken: '' }, { accessToken: 1, refreshToken: 2 }, { refreshToken: 'a\nb' }] },
};
for (const [id, { file, good, odd }] of Object.entries(logins)) {
  const answers = { ...book[id]?.variants[0]?.answers, 'POST https://api2.cursor.sh/oauth/token': { json: { access_token: 'invented-renewed' } } } as Record<string, Answer>;
  const add = (name: string, steps: Step[], files: Record<string, Json> = {}, world = answers) => out.push(own({ name: `${id}, ${name}`, core: credentials([]), files: { ...noFiles, ...files }, world, steps }));
  const save = (body: Json): Step => ({ method: 'PUT', target: at(id), body });
  const check: Step = { method: 'POST', target: at(id, '/validate') };
  add('saved, checked, removed', [...look(id), save(good), ...look(id), check, { target: `/api/quota/${id}` }, { method: 'DELETE', target: at(id) }, ...look(id), { method: 'DELETE', target: at(id) }, check]);
  add('extra fields and spaces', [save({ ...Object.fromEntries(Object.entries(good).map(([key, value]) => [key, `  ${value as string} `])), more: 1 }), ...look(id)]);
  for (const body of [...odd, null, [], {}, 'x'] as Json[]) add(`odd ${JSON.stringify(body)}`, [save(body), ...look(id)]);
  for (const content of [...odd, 'not json', '', '[]', 'null', { ...good, more: 1 }] as Json[]) add(`a file with ${JSON.stringify(content)}`, [...look(id), check, { target: `/api/quota/${id}` }], { [file]: content === null ? 'null' : content });
  for (const request of Object.keys(answers).filter((name) => book[id]?.variants[0]?.answers[name])) for (const [name, answer] of refusals) {
    const first = request.replace(/^(\w+) https:\/\//, '$1 ');
    add(`${first} ${name}`, [save(good), ...look(id)], {}, { ...answers, [request]: answer });
    add(`saved, ${first} ${name}`, [check], { [file]: good }, { ...answers, [request]: answer });
  }
  add('requests without JSON', [...['', '{', '{}'].flatMap((raw): Step[] => ['application/json', 'text/plain', ''].map((type): Step => ({ method: 'PUT', target: at(id), raw, headers: type ? { 'content-type': type } : {} }))),
    { method: 'PUT', target: at(id) }, save({ ...good, pad: 'x'.repeat(17_000) }), { ...check, body: { pad: 'x'.repeat(17_000) } }, { ...check, raw: '{', headers: { 'content-type': 'application/json' } }, { method: 'DELETE', target: at(id), body: { a: 1 } },
    { method: 'POST', target: at(id, '/import') }, { method: 'POST', target: at(id, '/import'), body: {} }, { method: 'POST', target: at(id) }, { method: 'PATCH', target: at(id) }, { target: at(id, '/validate') }]);
}
const cursor = logins.cursor as { file: string };
const world = { ...book.cursor?.variants[0]?.answers } as Record<string, Answer>;
const old = { accessToken: 'header.eyJleHAiOjE3MDAwMDAwMDB9.signature', refreshToken: 'invented-refresh' };
const renew = 'POST https://api2.cursor.sh/oauth/token';
for (const [name, answer] of [...refusals, ['a new token', { json: { access_token: 'invented-new' } }], ['a sign-out', { json: { shouldLogout: true } }], ['a sign-out with 401', { status: 401, json: { shouldLogout: true } }], ['a token that is not text', { json: { access_token: 7 } }], ['an empty token', { json: { access_token: '' } }]] as [string, Answer][]) {
  for (const [kind, content] of Object.entries({ old, 'only a renewal': { accessToken: '', refreshToken: 'invented-refresh' } })) out.push(own({ name: `cursor renewal, ${kind}, ${name}`, core: credentials([]), files: { ...noFiles, [cursor.file]: content }, world: { ...world, [renew]: answer },
    steps: [{ target: '/api/quota/cursor' }, { target: '/api/quota/cursor' }, { method: 'POST', target: at('cursor', '/validate') }, { target: at('cursor') }] }));
}
out.push(own({ name: 'cursor, old and nothing to renew with', core: credentials([]), files: { ...noFiles, [cursor.file]: { accessToken: old.accessToken, refreshToken: '' } }, world, steps: [{ target: '/api/quota/cursor' }, { target: at('cursor') }, { method: 'POST', target: at('cursor', '/validate') }] }));
for (const id of ['claude', 'nobody', 'opencode-go', '__proto__', 'CURSOR']) out.push(own({ name: `unknown ${id}`, core: credentials([]), files: noFiles, world: {}, steps: [{ target: at(id) }, { method: 'PUT', target: at(id), body: { usageToken: 'x' } }, { method: 'DELETE', target: at(id) }, { method: 'POST', target: at(id, '/validate') }, { method: 'POST', target: at(id, '/import') }] }));
// Files of providers that used to keep a login here.
out.push(own({ name: 'leftovers', core: credentials([]), files: { ...noFiles, 'data/quota/opencode-go.json': { apiKey: 'invented' }, 'data/quota/ollama-cloud.json': { cookie: 'invented' } }, world: {}, steps: [{ target: '/api/quota/providers' }, { target: '/api/quota/opencode-go' }, { target: '/api/quota/ollama-cloud' }] }));
// What the saved Console budgets add to OpenCode Go.
for (const variant of (book['opencode-go']?.variants ?? [])) for (const [name, limits] of Object.entries({ 'with a plan': book.consoleBudgets.limits, 'without a plan': { ...(book.consoleBudgets.limits as Record<string, Json>), go: undefined as unknown as Json }, 'no budgets': { workspace: {}, budgets: [] }, nothing: null, 'a broken budget': { workspace: { name: 'W' }, budgets: [{ id: 'x' }, ...((book.consoleBudgets.limits as { budgets: Json[] }).budgets)] } }))
  for (const answers of [variant.answers, {}]) out.push(own({ name: `budgets, ${variant.name}, ${name}${Object.keys(answers).length ? '' : ', no answers'}`, core: { ...credentials(variant.credentials ?? book['opencode-go']?.credentials ?? []), 'GET /api/experimental/usage/limits': { json: { location: {}, data: limits } } } as Scene['core'], files: noFiles, world: answers, steps: [{ target: '/api/quota/opencode-go' }] }));
out.push(own({ name: 'budgets, no login', core: { ...credentials([]), 'GET /api/experimental/usage/limits': { json: { location: {}, data: { ...(book.consoleBudgets.limits as Record<string, Json>), go: undefined } } } } as Scene['core'], files: noFiles, world: {}, steps: [{ target: '/api/quota/opencode-go' }] }));
// The daily check takes every 9th.
export default process.env.RUN ? out.filter((scene, i) => i % 9 === 0 || / good$/.test(scene.name)) : out;

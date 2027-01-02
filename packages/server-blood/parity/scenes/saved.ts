import type { Json } from '../model.ts';
import type { Answer, Scene, Step } from '../scenes.ts';
import { isObject, type JsonObject } from './play/json.ts';
import { book, credentials, noFiles, own, refusals } from './providers.ts';

const out: Scene[] = [];
const at = (id: string, tail = '') => `/api/quota/credentials/${id}${tail}`;
const look = (id: string): Step[] => [{ target: at(id) }, { target: '/api/quota/providers' }];
type Login = { file: string; good: JsonObject; odd: Json[] };
const login = (file: string, good: JsonObject, odd: Json[]): Login => ({ file, good, odd });
const logins = {
  'exe-dev': login('data/quota/exe-dev.json', { usageToken: 'invented-exe-token' }, [{ usageToken: '' }, { usageToken: '  ' }, { usageToken: 'a\nb' }, { usageToken: 7 }, { token: 'x' }]),
  zenmux: login('data/quota/zenmux.json', { platformApiKey: 'invented-key' }, [{ platformApiKey: '' }, { platformApiKey: ' \t' }, { platformApiKey: 'a\r' }, { platformApiKey: null }]),
  cursor: login('data/quota/cursor.json', { accessToken: 'header.eyJzdWIiOiJhdXRoMHx1c2VyX3Rlc3QiLCJleHAiOjQxMDI0NDQ4MDB9.signature', refreshToken: 'invented-refresh' }, [{ accessToken: '', refreshToken: '' }, { accessToken: 1, refreshToken: 2 }, { refreshToken: 'a\nb' }]),
};
for (const [id, { file, good, odd }] of Object.entries(logins)) {
  const answers = { ...book[id]?.variants[0]?.answers, 'POST https://api2.cursor.sh/oauth/token': { json: { access_token: 'invented-renewed' } } } satisfies Record<string, Answer>;
  const add = (name: string, steps: Step[], files: Record<string, Json> = {}, world = answers) => out.push(own({ name: `${id}, ${name}`, core: credentials([]), files: { ...noFiles, ...files }, world, steps }));
  const save = (body: Json): Step => ({ method: 'PUT', target: at(id), body });
  const check: Step = { method: 'POST', target: at(id, '/validate') };
  add('saved, checked, removed', [...look(id), save(good), ...look(id), check, { target: `/api/quota/${id}` }, { method: 'DELETE', target: at(id) }, ...look(id), { method: 'DELETE', target: at(id) }, check]);
  add('extra fields and spaces', [save({ ...Object.fromEntries(Object.entries(good).map(([key, value]) => [key, `  ${value} `])), more: 1 }), ...look(id)]);
  for (const body of [...odd, null, [], {}, 'x']) add(`odd ${JSON.stringify(body)}`, [save(body), ...look(id)]);
  const fileContents = [...odd, 'not json', '', '[]', 'null', { ...good, more: 1 }] satisfies Json[];
  for (const content of fileContents) add(`a file with ${JSON.stringify(content)}`, [...look(id), check, { target: `/api/quota/${id}` }], { [file]: content === null ? 'null' : content });
  for (const request of Object.keys(answers).filter((name) => book[id]?.variants[0]?.answers[name])) for (const [name, answer] of refusals) {
    const first = request.replace(/^(\w+) https:\/\//, '$1 ');
    add(`${first} ${name}`, [save(good), ...look(id)], {}, { ...answers, [request]: answer });
    add(`saved, ${first} ${name}`, [check], { [file]: good }, { ...answers, [request]: answer });
  }
  add('requests without JSON', [...['', '{', '{}'].flatMap((raw): Step[] => ['application/json', 'text/plain', ''].map((type): Step => ({ method: 'PUT', target: at(id), raw, headers: type ? { 'content-type': type } : {} }))),
    { method: 'PUT', target: at(id) }, save({ ...good, pad: 'x'.repeat(17_000) }), { ...check, body: { pad: 'x'.repeat(17_000) } }, { ...check, raw: '{', headers: { 'content-type': 'application/json' } }, { method: 'DELETE', target: at(id), body: { a: 1 } },
    { method: 'POST', target: at(id, '/import') }, { method: 'POST', target: at(id, '/import'), body: {} }, { method: 'POST', target: at(id) }, { method: 'PATCH', target: at(id) }, { target: at(id, '/validate') }]);
}
const cursor = logins.cursor;
const world = { ...book.cursor?.variants[0]?.answers };
const old = { accessToken: 'header.eyJleHAiOjE3MDAwMDAwMDB9.signature', refreshToken: 'invented-refresh' };
const renew = 'POST https://api2.cursor.sh/oauth/token';
const renewals = [...refusals, ['a new token', { json: { access_token: 'invented-new' } }], ['a sign-out', { json: { shouldLogout: true } }], ['a sign-out with 401', { status: 401, json: { shouldLogout: true } }], ['a token that is not text', { json: { access_token: 7 } }], ['an empty token', { json: { access_token: '' } }]] satisfies [string, Answer][];
for (const [name, answer] of renewals) {
  for (const [kind, content] of Object.entries({ old, 'only a renewal': { accessToken: '', refreshToken: 'invented-refresh' } })) out.push(own({ name: `cursor renewal, ${kind}, ${name}`, core: credentials([]), files: { ...noFiles, [cursor.file]: content }, world: { ...world, [renew]: answer },
    steps: [{ target: '/api/quota/cursor' }, { target: '/api/quota/cursor' }, { method: 'POST', target: at('cursor', '/validate') }, { target: at('cursor') }] }));
}
out.push(own({ name: 'cursor, old and nothing to renew with', core: credentials([]), files: { ...noFiles, [cursor.file]: { accessToken: old.accessToken, refreshToken: '' } }, world, steps: [{ target: '/api/quota/cursor' }, { target: at('cursor') }, { method: 'POST', target: at('cursor', '/validate') }] }));
for (const id of ['claude', 'nobody', 'opencode-go', '__proto__', 'CURSOR']) out.push(own({ name: `unknown ${id}`, core: credentials([]), files: noFiles, world: {}, steps: [{ target: at(id) }, { method: 'PUT', target: at(id), body: { usageToken: 'x' } }, { method: 'DELETE', target: at(id) }, { method: 'POST', target: at(id, '/validate') }, { method: 'POST', target: at(id, '/import') }] }));
out.push(own({ name: 'leftovers', core: credentials([]), files: { ...noFiles, 'data/quota/opencode-go.json': { apiKey: 'invented' }, 'data/quota/ollama-cloud.json': { cookie: 'invented' } }, world: {}, steps: [{ target: '/api/quota/providers' }, { target: '/api/quota/opencode-go' }, { target: '/api/quota/ollama-cloud' }] }));
const limitValue = book.consoleBudgets.limits;
if (!isObject(limitValue)) throw new Error('console budgets limits must be an object');
const budgetLimits = limitValue;
const budgetRows = budgetLimits.budgets;
if (!Array.isArray(budgetRows)) throw new Error('console budgets must be a list');
for (const variant of (book['opencode-go']?.variants ?? [])) for (const [name, limits] of Object.entries({ 'with a plan': book.consoleBudgets.limits, 'without a plan': { ...budgetLimits, go: undefined }, 'no budgets': { workspace: {}, budgets: [] }, nothing: null, 'a broken budget': { workspace: { name: 'W' }, budgets: [{ id: 'x' }, ...budgetRows] } }))
  for (const answers of [variant.answers, {}]) out.push(own({ name: `budgets, ${variant.name}, ${name}${Object.keys(answers).length ? '' : ', no answers'}`, core: { ...credentials(variant.credentials ?? book['opencode-go']?.credentials ?? []), 'GET /api/experimental/usage/limits': { json: { location: {}, data: limits } } }, files: noFiles, world: answers, steps: [{ target: '/api/quota/opencode-go' }] }));
out.push(own({ name: 'budgets, no login', core: { ...credentials([]), 'GET /api/experimental/usage/limits': { json: { location: {}, data: { ...budgetLimits, go: undefined } } } }, files: noFiles, world: {}, steps: [{ target: '/api/quota/opencode-go' }] }));
export default process.env.RUN ? out.filter((scene, i) => i % 9 === 0 || / good$/.test(scene.name)) : out;

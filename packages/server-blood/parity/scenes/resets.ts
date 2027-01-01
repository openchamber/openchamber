// Limit resets and gifts: what the lists say, and everything that can happen to the one request that
// spends a reset.
import type { Json } from '../model.ts';
import type { Answer, Scene, Step } from '../scenes.ts';
import { book, broken, credentials, noFiles, own, refusals } from './providers.ts';

const out: Scene[] = [];
const login = (integrationID: string, value: Record<string, Json>) => credentials([{ id: 'cred_1', integrationID, label: 'Work', active: true, value }]);
const oauth = (more: Record<string, Json> = {}): Record<string, Json> => ({ type: 'oauth', methodID: 'oauth', access: 'invented-access', refresh: 'invented-refresh', expires: 4102444800000, metadata: {}, ...more });
const cores = { claude: login('anthropic', oauth()), codex: login('openai', oauth({ methodID: 'chatgpt-browser', metadata: { accountID: 'acct_codex123' } })) };
const list = (id: string): Step => ({ target: `/api/quota/${id}/limit-resets` });
// `<account>` is the mark the last list gave.
const use = (id: string, more: Record<string, Json> = {}, rest: Partial<Step> = {}): Step => ({ method: 'POST', target: `/api/quota/${id}/limit-reset/use`, body: { kind: id === 'claude' ? 'weekly' : 'general', account: '<account>', ...more }, ...rest });
const add = (name: string, id: 'claude' | 'codex', world: Record<string, Answer>, steps: Step[], more: Partial<Scene> = {}) => out.push(own({ name, core: cores[id], files: noFiles, world, steps, ...more }));
const spoken: [string, Json][] = [
  ...['reset', 'already_used', 'not_limited', 'cooldown', 'ineligible', 'unavailable', 'news'].flatMap((result): [string, Json][] => [[result, { result }], [`${result} with a reason`, { result, reason: 'Said so: 100%' }]]),
  ...['reset', 'nothing_to_reset', 'no_credit', 'already_redeemed', 'news'].map((code): [string, Json] => [`code ${code}`, { code }])];

for (const id of ['claude', 'codex'] as const) {
  for (const variant of book.resets[id]?.variants ?? []) {
    const kinds: Record<string, Json>[] = id === 'claude' ? [{ kind: 'weekly' }, { kind: 'session' }, { kind: 'model', model: 'Fable' }, { kind: 'model', model: 'Other' }, { kind: 'model' }, { kind: 'general' }] : [{}];
    for (const kind of kinds) add(`${id}, ${variant.name}: use ${JSON.stringify(kind)}`, id, variant.answers, [list(id), use(id, kind), list(id), use(id, kind)]);
    for (const [request, answer] of Object.entries(variant.answers)) {
      const short = request.replace(/^(\w+) https:\/\//, '$1 ');
      const kind = variant.name.startsWith('session') ? { kind: 'session' } : {};
      const all: [string, Answer][] = [...refusals, ...(answer.json === undefined ? [] : broken(answer.json).map((one): [string, Answer] => [one.at, { ...answer, json: one.value }])),
        ...(request.startsWith('POST') ? spoken.map(([name, json]): [string, Answer] => [name, { json }]) : [])];
      // The list and the mark first, then the trouble, twice.
      for (const [name, trouble] of all) add(`${id}, ${variant.name}: ${short} ${name}`, id, variant.answers, [list(id), { ...use(id, kind), world: { ...variant.answers, [request]: trouble } }, use(id, kind), list(id)]);
    }
  }
  const good = book.resets[id]?.variants[0]?.answers ?? {};
  add(`${id}, another account`, id, good, [list(id), use(id, { account: 'x' }), use(id, { account: 'x'.repeat(128) })]);
  add(`${id}, signed in again between`, id, good, [list(id), use(id, {}, { core: login(id === 'claude' ? 'anthropic' : 'openai', oauth({ access: 'invented-newer' })) })]);
  add(`${id}, no login`, id, good, [list(id), use(id)], { core: credentials([]) });
  add(`${id}, no list of logins`, id, good, [list(id), use(id)], { core: { 'GET /api/credential': { status: 500, json: {} } } });
  add(`${id}, old login`, id, good, [list(id), use(id)], { core: login(id === 'claude' ? 'anthropic' : 'openai', oauth({ expires: 1700000000000 })) });
  add(`${id}, old login that cannot be renewed`, id, good, [list(id), use(id)], { core: login(id === 'claude' ? 'anthropic' : 'openai', oauth({ expires: 1700000000000, refresh: '' })) });
  add(`${id}, two at once`, id, Object.fromEntries(Object.entries(good).map(([request, answer]) => [request, { ...answer, wait: 300 }])), [list(id), { target: '', together: [use(id), { target: '', settle: 100 }] }, { target: '', together: [use(id), use(id)] }]);
  add(`${id}, a limit after a list`, id, good, [list(id), { ...list(id), world: Object.fromEntries(Object.keys(good).map((request) => [request, { status: 429, json: {} }])) }, { ...list(id), world: good }, use(id), { target: `/api/quota/${id}` }]);
  add(`${id}, a limit before a list`, id, Object.fromEntries(Object.keys(good).map((request) => [request, { status: 429, headers: { 'retry-after': '120' }, json: {} }])), [list(id), list(id), { ...use(id, { account: 'x' }), world: good }]);
  add(`${id}, a refusal by access`, id, { ...good, 'GET https://chatgpt.com/backend-api/wham/usage': { status: 401, json: { error: { type: 'rejected_by_access_enforcement' } } } }, [list(id), use(id, { account: 'x' })], { files: { ...noFiles, 'home/.codex/auth.json': { tokens: { access_token: 'invented-cli', account_id: 'acct_cli' } } } });
  const bodies: Json[] = [null, [], {}, 'x', { kind: 'weekly' }, { account: 'x' }, { kind: 'weekly', account: '' }, { kind: 'weekly', account: 'x'.repeat(129) }, { kind: 'other', account: 'x' }, { kind: 1, account: 'x' }, { kind: 'general', account: 1 },
    { kind: 'general', account: 'x', model: '' }, { kind: 'general', account: 'x', model: 'm' }, { kind: 'model', account: 'x', model: 'm'.repeat(201) }, { kind: 'general', account: 'x', model: null }, { kind: 'general', account: 'x', more: 1 }];
  add(`${id}, odd requests`, id, good, [...bodies.map((body): Step => ({ method: 'POST', target: `/api/quota/${id}/limit-reset/use`, body })),
    ...['', '{', '{"kind":"weekly","account":"x"}'].flatMap((raw): Step[] => ['application/json', 'text/plain', 'application/json; charset=utf-8', 'application/vnd.api+json', ''].map((type): Step => ({ method: 'POST', target: `/api/quota/${id}/limit-reset/use`, raw, headers: type ? { 'content-type': type } : {} }))),
    { method: 'POST', target: `/api/quota/${id}/limit-reset/use`, body: { kind: 'weekly', account: 'x', pad: 'x'.repeat(17_000) } }]);
}
const gift = (more: Record<string, Json> = {}, id = 'zai-coding-plan'): Step => ({ method: 'POST', target: `/api/quota/${id}/gift-reset/use`, body: { recordId: 462029, resetType: 'FIVE_HOUR', grantType: 'GLOBAL', ...more } });
const url = 'POST https://api.z.ai/api/biz/customer-package-reset/use';
const key = login('zai-coding-plan', { type: 'key', key: 'invented-key' });
const good = { [url]: { json: { code: 200, msg: 'success', data: 462029, success: true } } };
const gifted = (name: string, steps: Step[], world: Record<string, Answer> = good, core = key) => out.push(own({ name: `gift, ${name}`, core, files: noFiles, world, steps }));
gifted('good', [gift(), gift({ resetType: 'WEEK', grantType: '  PERSONAL ' }), gift({}, 'zai'), gift({}, 'z.ai'), gift({}, 'claude'), gift({}, 'nobody')]);
gifted('odd requests', [...[{ recordId: '1' }, { recordId: null }, { recordId: 1.5 }, { recordId: -1 }, { recordId: 1e30 }, { resetType: 'MONTH' }, { resetType: 1 }, { grantType: '' }, { grantType: 5 }, { grantType: null }].map((more) => gift(more)),
  ...['', '{', 'null', '[]'].map((raw): Step => ({ method: 'POST', target: '/api/quota/zai-coding-plan/gift-reset/use', raw, headers: { 'content-type': 'application/json' } })),
  { method: 'POST', target: '/api/quota/zai-coding-plan/gift-reset/use', raw: '{"recordId":1,"resetType":"WEEK"}', headers: { 'content-type': 'text/plain' } },
  { method: 'POST', target: '/api/quota/zai-coding-plan/gift-reset/use', body: { recordId: 1, resetType: 'WEEK', pad: 'x'.repeat(17_000) } }, { method: 'POST', target: '/api/quota/zai-coding-plan/gift-reset/use' }]);
gifted('no login', [gift()], good, credentials([]));
gifted('no list of logins', [gift()], good, { 'GET /api/credential': { status: 500, json: {} } });
gifted('a sign-in instead of a key', [gift()], good, login('zai', oauth()));
for (const [name, answer] of refusals) gifted(name, [gift()], { [url]: answer });
for (const json of [{ success: false, msg: 'Used already' }, { success: 'true' }, { success: false }, { success: false, msg: 7 }, { success: true }, { success: false, msg: '' }] as Json[]) gifted(JSON.stringify(json), [gift()], { [url]: { json } });
// The daily check takes every 23th.
export default process.env.RUN ? out.filter((scene, i) => i % 23 === 0 || / good$/.test(scene.name)) : out;

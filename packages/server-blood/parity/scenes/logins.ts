// Who the server takes a login from, before any provider answers well: no login, a second one, an
// inactive, an expired, a broken list.
import type { Json } from '../model.ts';
import type { Scene } from '../scenes.ts';
import { book, credentials, noFiles, own } from './providers.ts';

const ids = Object.keys(book).filter((id) => Array.isArray(book[id]?.variants) && !['resets', 'gift', 'consoleBudgets'].includes(id));
const aliases = ['anthropic', 'claude', 'claude-agent', 'claude-code', 'cline-pass', 'openai', 'codex', 'chatgpt', 'cursor', 'deepinfra', 'deep-infra', 'deep_infra', 'deepseek', 'exe-dev', 'hyper', 'zai-coding-plan', 'zai', 'z.ai',
  'zhipuai-coding-plan', 'zhipuai', 'zhipu', 'kimi-code-plan-cn', 'kimi-for-coding', 'kimi', 'kimi-code-plan-global', 'openrouter', 'nano-gpt', 'nanogpt', 'nano_gpt', 'github-copilot', 'copilot', 'minimax-coding-plan', 'minimax-cn-coding-plan',
  'ollama-cloud', 'ollamacloud', 'wafer', 'wafer-ai', 'wafer_ai', 'wafer.ai', 'opencode', 'opencode-go', 'neuralwatt', 'kilo', 'kilocode', 'kilo-code', 'zenmux', 'xai', 'mistral', 'somebody-else'];
const key = (value: Json = 'invented-key'): Record<string, Json> => ({ type: 'key', key: value });
const oauth = (more: Record<string, Json> = {}): Record<string, Json> => ({ type: 'oauth', methodID: 'oauth', access: 'invented-access', refresh: 'invented-refresh', expires: 4102444800000, metadata: {}, ...more });
const entry = (integrationID: string, value: Record<string, Json>, more: { id?: string; label?: Json; active?: boolean } = {}) => ({ id: 'cred_1', integrationID, label: 'Work', active: true, value, ...more });
const everything = [{ target: '/api/quota/providers' }, { target: '/api/quota/accounts/readable?providers=' + 'claude,codex,cursor,kimi-for-coding,opencode,xai' }, { target: '/api/quota/accounts/usage?providers=' + 'claude,codex,cursor,kimi-for-coding,opencode,xai' }];
const out: Scene[] = [];
const add = (name: string, core: Scene['core'], more: Partial<Scene> = {}) => out.push(own({ name, core, files: noFiles, world: {}, steps: everything, ...more }));

add('no logins', credentials([]));
add('no list of logins', { 'GET /api/credential': { status: 500, json: { error: 'broken' } } });
for (const alias of aliases) {
  const all = [...everything, ...ids.filter((id) => book[id]).map((id) => ({ target: `/api/quota/${id}` }))];
  add(`${alias} with a key`, credentials([entry(alias, key())]), { steps: all });
  add(`${alias} with a sign-in`, credentials([entry(alias, oauth())]), { steps: all });
  add(`${alias} with an empty key`, credentials([entry(alias, key(''))]));
  add(`${alias} with a blank key`, credentials([entry(alias, key('   '))]));
  add(`${alias} with an empty sign-in`, credentials([entry(alias, oauth({ access: '', refresh: '' }))]));
  add(`${alias} with an old sign-in`, credentials([entry(alias, oauth({ expires: 1700000000000 }))]), { steps: all });
  add(`${alias} with an old sign-in that cannot be renewed`, credentials([entry(alias, oauth({ expires: 1700000000000, refresh: '' }))]), { steps: all });
  add(`${alias} switched off`, credentials([entry(alias, key(), { active: false })]));
  add(`${alias} twice`, credentials([entry(alias, key('invented-first')), entry(alias, key('invented-second'), { id: 'cred_2', label: 'Home' })]), { steps: all });
}
for (const [name, value] of Object.entries({ openai: oauth({ methodID: 'chatgpt-browser', metadata: { accountID: 'acc_1' } }), anthropic: oauth() })) {
  const good = { 'GET https://chatgpt.com/backend-api/wham/usage': book.codex?.variants[0]?.answers['GET https://chatgpt.com/backend-api/wham/usage'] ?? {}, 'GET https://api.anthropic.com/api/oauth/usage': book.claude?.variants[0]?.answers['GET https://api.anthropic.com/api/oauth/usage'] ?? {} };
  const list = `/api/quota/accounts/usage?providers=claude,codex`;
  const pair = credentials([entry(name, value), entry(name, { ...value, access: 'invented-other' }, { id: 'cred_2', label: 'Home', active: false })]);
  add(`${name}, two accounts read`, pair, { world: good, steps: [{ target: list }, { target: list }, { target: `${list}&refresh=1` }, { target: '/api/quota/accounts/readable?providers=claude,codex' }] });
  for (const status of [401, 403, 429, 500]) add(`${name}, two accounts refused with ${status}`, pair, { world: Object.fromEntries(Object.keys(good).map((url) => [url, { status, headers: status === 429 ? { 'retry-after': '100' } : {}, json: {} }])), steps: [{ target: list }, { target: `${list}&refresh=1` }] });
  add(`${name}, a good read and then a limit`, pair, { world: good, steps: [{ target: list }, { target: `${list}&refresh=1`, world: Object.fromEntries(Object.keys(good).map((url) => [url, { status: 429, json: {} }])) }, { target: list }] });
}
const queries = ['', '?providers=', '?providers=claude&refresh=0', '?providers=claude&refresh=', '?providers=CLAUDE', '?providers=claude,,codex', '?providers=claude&providers=codex', '?providers=nobody', `?providers=${'a'.repeat(1025)}`, '?providers=claude&other=1', '?providers[]=claude', '?providers=claude%2Ccodex'];
add('ways to ask for accounts', credentials([entry('openai', oauth({ methodID: 'chatgpt-browser' }))]), { steps: queries.flatMap((query) => [{ target: `/api/quota/accounts/readable${query}` }, { target: `/api/quota/accounts/usage${query}` }]) });
add('ways to name a provider', credentials([]), { steps: ['nobody', 'constructor', '__proto__', 'ext-thing', 'CLAUDE', 'x'.repeat(200), 'ключ', 'extensions', 'github-copilot-addon'].flatMap((id) => [
  { target: `/api/quota/${id}` }, { target: `/api/quota/${id}/limit-resets` }, { target: `/api/quota/credentials/${id}` }]) });
// The daily check takes every 11th.
export default process.env.RUN ? out.filter((_, i) => i % 11 === 0) : out;

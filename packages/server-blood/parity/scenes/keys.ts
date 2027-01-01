// Logins that come with the launch environment, a chosen Claude folder or a reference in the OpenCode config.
// The variables are given to the stand, so each set is its own run: KEYS=folder|token|files|plain, with STANDS below
// as the options of stand.ts.
import type { Json } from '../model.ts';
import type { Answer, Scene, Step } from '../scenes.ts';
import { book, credentials, noFiles, own } from './providers.ts';

// Cursor's own shape, so that the name inside it can be read.
const header = 'header.eyJzdWIiOiJhdXRoMHx1c2VyX3Rlc3QiLCJleHAiOjQxMDI0NDQ4MDB9.signature';
export const STANDS: Record<string, Record<string, string>> = {
  folder: { CLAUDE_CONFIG_DIR: '/p/home/launch-claude', CODEX_HOME: '/p/home/launch-codex', CLAUDE_CODE_OAUTH_TOKEN: 'launch-claude-token', CURSOR_TOKEN: header, CURSOR_REFRESH_TOKEN: 'launch-cursor-refresh', ZHIPU_LAB_KEY: 'launch-zhipu-key' },
  token: { CLAUDE_CODE_OAUTH_TOKEN: ' launch-claude-token ', CURSOR_ACCESS_TOKEN: 'launch-cursor-access', CODEX_HOME: 'relative-codex', EMPTY_LAB_KEY: '' },
  files: { CURSOR_TOKEN_FILE: '/p/home/cursor-token', CURSOR_REFRESH_TOKEN_FILE: '/p/home/cursor-refresh', CODEX_HOME: ' ', CLAUDE_CONFIG_DIR: 'relative-claude' },
  plain: {},
};
const kind = process.env.KEYS ?? 'plain';
const answers = Object.assign({}, ...['claude', 'codex', 'cursor', 'zhipuai-coding-plan'].map((id) => book[id]?.variants[0]?.answers), ...Object.values(book.resets).map((item) => item.variants[0]?.answers)) as Record<string, Answer>;
const cli = (more: Record<string, Json> = {}): Json => ({ claudeAiOauth: { accessToken: 'invented-cli', refreshToken: 'invented-cli-refresh', expiresAt: 4102444800000, subscriptionType: 'max', ...more } });
const codex = (more: Record<string, Json> = {}): Json => ({ auth_mode: 'chatgpt', tokens: { access_token: 'invented-codex', refresh_token: 'invented-codex-refresh', account_id: 'acct_1', ...more } });
const places = ['home/launch-claude/.credentials.json', 'home/settings-claude/.credentials.json', 'home/service-claude/.credentials.json', 'project/relative-claude/.credentials.json', 'project/relative-codex/auth.json', 'home/launch-codex/auth.json', 'home/cursor-token', 'home/cursor-refresh', 'home/zhipu-key',
  'home/.config/opencode/service.json', 'home/.config/opencode/zhipu-key', 'home/.config/opencode/opencode.json', 'data/environment.json'];
const clean: Record<string, Json> = { ...noFiles, ...Object.fromEntries(places.map((name) => [name, null])) };
const entry = (integrationID: string, value: Record<string, Json>) => ({ id: `cred_${integrationID}`, integrationID, label: 'Work', active: true, value });
const claude = entry('anthropic', { type: 'oauth', methodID: 'oauth', access: 'invented-open', refresh: 'invented-open-refresh', expires: 4102444800000, metadata: {} });
const openai = entry('openai', { type: 'oauth', methodID: 'chatgpt-browser', access: 'invented-openai', refresh: 'invented-openai-refresh', expires: 4102444800000, metadata: { accountID: 'acct_2' } });
const look = (...ids: string[]): Step[] => [{ target: '/api/quota/providers' }, ...ids.flatMap((id): Step[] => [{ target: `/api/quota/${id}` }, ...(id === 'claude' || id === 'codex' ? [{ target: `/api/quota/${id}/limit-resets` }] : [])]), { target: '/api/quota/accounts/readable?providers=claude,codex,cursor' }, { target: '/api/quota/accounts/usage?providers=claude,codex,cursor' }];
const out: Scene[] = [];
const add = (name: string, files: Record<string, Json>, steps: Step[], more: Partial<Scene> = {}) => out.push(own({ name: `${kind}: ${name}`, core: credentials([]), world: answers, files: { ...clean, ...files }, steps, ...more }));

const folders: Record<string, string> = { launch: 'home/launch-claude/.credentials.json', home: 'home/.claude/.credentials.json', settings: 'home/settings-claude/.credentials.json', service: 'home/service-claude/.credentials.json', relative: 'project/relative-claude/.credentials.json' };
add('nobody signed in', {}, look('claude', 'codex', 'cursor', 'zhipuai-coding-plan'));
add('everybody in OpenCode', {}, look('claude', 'codex', 'cursor'), { core: credentials([claude, openai]) });
for (const [name, file] of Object.entries(folders)) {
  add(`Claude in ${name}`, { [file]: cli() }, look('claude'));
  add(`Claude in ${name} and in OpenCode`, { [file]: cli() }, look('claude'), { core: credentials([claude]) });
}
for (const [name, more] of Object.entries({ old: { expiresAt: 1700000000000 }, 'old without a renewal': { expiresAt: 1700000000000, refreshToken: '' }, empty: { accessToken: '' }, 'without a plan': { subscriptionType: null } } as Record<string, Record<string, Json>>))
  for (const place of ['launch', 'home', 'relative']) add(`Claude in ${place}, ${name}`, { [folders[place] ?? '']: cli(more) }, look('claude'), { core: credentials(name === 'empty' ? [claude] : []) });
for (const status of [401, 403, 429]) {
  const no = Object.fromEntries(Object.keys(answers).map((request) => [request, { status, json: {} }])) as Record<string, Answer>;
  add(`refused with ${status}`, { [folders.launch ?? '']: cli(), [folders.home ?? '']: cli(), 'home/launch-codex/auth.json': codex(), 'home/.codex/auth.json': codex(), 'home/cursor-token': header }, look('claude', 'codex', 'cursor'), { world: no });
}
// A folder saved in Settings is a case of opencode/life.ts: the old server keeps that file in memory.
add('a folder of the service', { [folders.service ?? '']: cli(), [folders.home ?? '']: cli({ accessToken: 'invented-other' }), 'home/.config/opencode/service.json': { env: { CLAUDE_CONFIG_DIR: '/p/home/service-claude' } } }, look('claude'));
for (const text of ['{', '[]', '{"env":[]}', '{"env":{"CLAUDE_CONFIG_DIR":7}}', '{"env":{"CLAUDE_CONFIG_DIR":""}}']) add(`service.json is ${text}`, { [folders.home ?? '']: cli(), 'home/.config/opencode/service.json': text }, look('claude'));
add('broken Settings variables', { [folders.home ?? '']: cli(), [folders.launch ?? '']: cli(), 'data/environment.json': '{' }, look('claude'), { core: credentials([claude]) });

const codexes: Record<string, string> = { launch: 'home/launch-codex/auth.json', home: 'home/.codex/auth.json', relative: 'project/relative-codex/auth.json' };
for (const [name, file] of Object.entries(codexes)) {
  add(`Codex in ${name}`, { [file]: codex() }, look('codex'));
  add(`Codex in ${name} and in OpenCode`, { [file]: codex() }, look('codex'), { core: credentials([openai]) });
  add(`Codex in ${name}, no account`, { [file]: codex({ account_id: null }) }, look('codex'));
  add(`Codex in ${name}, empty`, { [file]: codex({ access_token: ' ' }) }, look('codex'));
  add(`Codex in ${name}, broken`, { [file]: '{' }, look('codex'));
}

const managed = { accessToken: 'header.eyJzdWIiOiJvdGhlciIsImV4cCI6NDEwMjQ0NDgwMH0.signature', refreshToken: 'invented-managed' };
const renew = 'POST https://api2.cursor.sh/oauth/token';
const cursor = [...look('cursor'), { target: '/api/quota/credentials/cursor' }, { method: 'POST', target: '/api/quota/credentials/cursor/validate' }, { target: '/api/quota/cursor' }] as Step[];
for (const [name, files] of Object.entries({ nothing: {}, 'a saved login': { 'data/quota/cursor.json': managed }, 'a token file': { 'home/cursor-token': `${header}\n` }, 'a renewal file': { 'home/cursor-refresh': 'invented-refresh\n' }, 'both files': { 'home/cursor-token': ' header.eyJleHAiOjE3MDAwMDAwMDB9.signature ', 'home/cursor-refresh': 'invented-refresh' }, 'empty files': { 'home/cursor-token': '\n', 'home/cursor-refresh': '', 'data/quota/cursor.json': managed } } as Record<string, Record<string, Json>>))
  for (const [how, world] of Object.entries({ good: { ...answers, [renew]: { json: { access_token: 'invented-new' } } }, 'refused once': { ...answers, 'POST https://api2.cursor.sh/aiserver.v1.DashboardService/GetCurrentPeriodUsage': { status: 401, json: {} }, [renew]: { json: { access_token: 'invented-new' } } }, 'signed out': { 'POST https://api2.cursor.sh/aiserver.v1.DashboardService/GetCurrentPeriodUsage': { status: 401, json: {} }, [renew]: { json: { shouldLogout: true } } } } as Record<string, Record<string, Answer>>))
    add(`Cursor with ${name}, ${how}`, files, cursor, { world });

const config = (apiKey: Json, id = 'zhipuai-coding-plan'): Json => ({ provider: { [id]: { options: { apiKey } } } });
const zhipu = [...look('zhipuai-coding-plan')];
for (const [name, value] of Object.entries({ itself: 'invented-key', 'with spaces': '  invented-key ', 'a variable': '{env:ZHIPU_LAB_KEY}', 'an empty variable': '{env:EMPTY_LAB_KEY}', 'no such variable': '{env:NO_LAB_KEY}', 'an odd variable': '{env:7 x}', 'a variable among words': 'x{env:ZHIPU_LAB_KEY}', 'a file': '{file:/p/home/zhipu-key}', 'a file at home': '{file:~/zhipu-key}', 'a file nearby': '{file:zhipu-key}', 'a file nearby with a dot': '{file:./zhipu-key}', 'no such file': '{file:/p/home/none}', 'a file in capitals': '{FILE:/p/home/zhipu-key}', 'an empty file name': '{file:}', number: 7, empty: '' } as Record<string, Json>)) {
  add(`Zhipu key is ${name}`, { 'home/.config/opencode/opencode.json': config(value), 'home/zhipu-key': 'invented-far\n', 'home/.config/opencode/zhipu-key': 'invented-near\n' }, zhipu);
}
for (const id of ['zhipuai', 'zhipu', 'zai', 'zhipuai-coding-plan']) add(`Zhipu key under ${id}`, { 'home/.config/opencode/opencode.json': config('invented-key', id) }, zhipu);
add('Zhipu key in both', { 'home/.config/opencode/opencode.json': config('invented-key') }, zhipu, { core: credentials([entry('zhipuai-coding-plan', { type: 'key', key: 'invented-stored' })]) });
add('a key of another provider in the config', { 'home/.config/opencode/opencode.json': { provider: { openrouter: { options: { apiKey: 'invented' } }, deepseek: { options: { apiKey: '{env:ZHIPU_LAB_KEY}' } } } } }, look('openrouter', 'deepseek'));
export default process.env.RUN ? out.filter((_, i) => i % 4 === 0) : out;
if (import.meta.main) console.log(Object.entries(STANDS[process.argv[2] ?? ''] ?? {}).map(([name, value]) => `--env=${name}=${value}`).join('\n'));

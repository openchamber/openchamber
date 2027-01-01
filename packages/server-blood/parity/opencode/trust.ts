// What a project folder may start, the answers about it and the approval that follows a saved MCP server.
import type { Json } from '../model.ts';
import { del, get, patch, post, type Scene, type Step } from './scenes.ts';

const home = 'home/.config/opencode';
const ask = (folder: string, more = '') => `/api/opencode/trust?directory=${encodeURIComponent(folder)}${more}`;
const both = (folder = '/p/project'): Step[] => [get(ask(folder)), get(ask(folder, '&activation=true'))];
// Runs once for a folder that was never seen, so nothing in it is approved.
const fresh = (id: string, files: Record<string, string>, steps: Step[] = [], folder = '/p/fresh'): Scene =>
  ({ id: `trust ${id}`, files: { 'fresh/': '', ...files }, steps: [...both(folder), post('/api/opencode/trust', { directory: folder, fingerprint: null }), post('/api/opencode/trust?activation=true', { directory: folder, fingerprint: 'wrong' }), ...steps] });
const asks = JSON.stringify({ permission: { bash: 'ask', 'my_*': 'deny' }, agent: { a: { permission: { edit: 'ask' } } } });
const documents: Record<string, string> = {
  empty: '', blank: ' \n', comment: '// later', object: '{}', null: 'null', list: '[]', text: '"x"', broken: '{broken', commas: '{"a":1,,}', trailing: '{"plugin":["x",],}', bom: '\ufeff{"plugin":["x"]}', tail: '{"plugin":["x"]}}', quotes: "{'plugin':['x']}", open: '/* open',
  plugins: '{"plugin":["pkg",["pkg2",{"a":1}],{"package":"pkg3"},1,"","-off",null,{}],"plugins":["./local.js","file:///p/fresh/local.js","file:local.js","file://other/x.js","file:///p/a%2Fb.js","./gone.js","./dir","~/x.js","/p/fresh/local.js"]}',
  'plugin section': '{"plugin":{"a":1},"plugins":"x"}',
  mcp: '{"mcp":{"old":{"type":"local","command":["a","b"]},"text":{"type":"local","command":"a b"},"off":{"type":"local","command":["c"],"enabled":false},"none":{"type":"local"},"bad":{"type":"local","command":[1]},"far":{"type":"remote","url":"https://x.invalid/{env:KEY}","headers":{"A":"{file:./k}"}},"servers":{"new":{"type":"local","command":["d"],"disabled":true,"timeout":5,"environment":{"B":"1","A":"2"}},"old":{"type":"local","command":["e"]}},"timeout":5}}',
  'mcp timeout': '{"mcp":{"servers":{"type":"local","command":["x"]},"timeout":{"type":"local","command":["y"]}}}',
  commands: '{"lsp":{"a":{"command":["x","y"],"env":{"Z":1}},"b":{"command":"q"},"c":{"disabled":true},"d":{"command":[1]},"e":5},"formatter":{"f":{"command":["p"]}},"lsp2":1}',
  'commands off': '{"lsp":false,"formatter":false}', shell: '{"shell":" /bin/zsh "}', 'relative shell': '{"shell":"zsh"}', 'no shell': '{"shell":5}',
  tokens: '{"model":"{env:MODEL}","x":"{file:./a} {env:MODEL} {env:}",\n // {env:SKIPPED}\n "y":"{env:TWO}" // {env:SHOWN}\n}',
  permissions: '{"permission":{"bash":"allow","edit":{"src/*":"allow","b":"deny"},"my_tool":"allow","webfetch":"allow"},"tools":{"write":true,"bash":false},"permissions":[{"action":"shell","effect":"allow"},{"action":"edit","resource":"x","effect":"allow"},{"action":"edit"},7],"agent":{"z":{"permission":"allow"},"y":{"tools":{"bash":true}}},"agents":{"a":{"permission":{"task":"allow"}}},"mode":{"m":{"permission":{"patch":"allow"}}}}',
  'permission word': '{"permission":"allow"}', harmless: '{"model":"a/b","$schema":"x","command":{"a":{"template":"t"}},"skills":["~/x","https://s.invalid"],"worktree":{"directory":"w"}}',
};
const script = (text: string) => ({ 'fresh/.opencode/plugin/a.ts': text, 'fresh/.opencode/plugin/b.js': 'export {}', 'fresh/lib.ts': 'import "./next.js"', 'fresh/next.ts': 'export {}', 'fresh/dir/index.js': 'x' });
const scripts = [
  'import a from "../../lib.js"', "import '../../lib'", 'const a = require(`../../dir`)', 'import("../../none")', 'import(variable); import "pkg"', 'import "../../l\\u0069b.js"', "import '../../a\n'", 'import "${x}./y"', 'reimport "./x"', 'from"./q"', "import x from './a'b'; import './b'", 'import\n"../../lib.ts"', 'import "file:///p/fresh/lib.ts"', 'import "/p/fresh/lib.ts"', 'import {\n a } from "../../lib.mjs"', '\xff\xfe import "../../lib"',
];
const agents: Record<string, string> = {
  plain: '---\npermission:\n  bash: allow\n---\nx', crlf: '---\r\npermission:\r\n  bash: allow\r\n---\r\nx', colon: '---\ndescription: a: b\ntools:\n  bash: true\n---\n', broken: '---\npermission: [\n---\n', 'broken quiet': '---\na: [\n---\n', none: 'permission', open: '---\npermission: allow\n', word: '---\npermission: allow\n---', empty: '---\n---\n', list: '---\npermissions:\n  - action: bash\n    effect: allow\n---\n', merged: '---\nx: &a\n  bash: allow\npermission:\n  <<: *a\n---\n', bracket: '---\nmodel: {a} b\npermission: allow\n---\n', tag: '---\nx: !t 1\npermission: allow\n---\n',
};
const local = (command: string, more: Record<string, Json> = {}) => ({ type: 'local', command: [command], ...more });
const saved = (id: string, mcp: Json, steps: Step[], more: Record<string, string> = {}): Scene => ({ id: `trust saved server ${id}`, files: { 'project/.opencode/opencode.json': JSON.stringify({ mcp }), ...more }, steps: [...both(), ...steps.flatMap((step) => [step, ...both()])] });
const at = '?directory=%2Fp%2Fproject';
export const trust = (): Scene[] => [
  { id: 'trust questions', files: { 'fresh/opencode.json': documents['mcp'] as string, 'chats/2027/': '', 'link': '-> /p/fresh' }, steps: [
    get('/api/opencode/trust'), get('/api/opencode/trust?directory='), get('/api/opencode/trust?directory=%20'), get('/api/opencode/trust?directory=/p/fresh&directory=/p/project'), get('/api/opencode/trust?directory[]=/p/fresh'),
    get('/api/opencode/trust', { headers: { 'x-opencode-directory': '/p/fresh' } }), get(ask('/p/project'), { headers: { 'x-opencode-directory': '/p/none' } }), get(ask(' /p/fresh ')), get(ask('/p/fresh/')), get(ask('/p/../p/fresh')), get(ask('/p/link')), get(ask('/p/link', '&activation=true')), get(ask('/p/none/deep')), get(ask('/p/fresh/opencode.json')), get(ask('/')),
    get(ask('/p/fresh', '&activation=1')), get(ask('/p/fresh', '&activation=true&activation=true')), get(ask('/p/fresh', '&other=1')), ...(['none', 'device', 'hub'] as const).map((who) => get(ask('/p/fresh'), { who })), get(ask('/nodes/x/y'), { who: 'hub' }),
    ...['PUT', 'PATCH', 'DELETE'].map((method): Step => ({ method, target: ask('/p/fresh'), body: {} })), { method: 'DELETE', target: ask('/p/fresh') },
    ...[{}, { directory: '/p/fresh' }, { fingerprint: null }, { directory: 5, fingerprint: null }, { directory: ' ', fingerprint: null }, { directory: '/p/fresh', fingerprint: 5 }, { directory: '/p/fresh', fingerprint: '' }, { directory: '/p/none', fingerprint: null }, { directory: '/p/none', fingerprint: 'x' }].map((body) => post('/api/opencode/trust', body)),
    ...['', '{', '[]', 'null', '"x"'].map((raw): Step => ({ method: 'POST', target: '/api/opencode/trust', raw })), { method: 'POST', target: '/api/opencode/trust', raw: '{"directory":"/p/project","fingerprint":null}', headers: { 'content-type': 'text/plain' } },
  ] },
  ...Object.entries(documents).map(([id, text]) => fresh(`document ${id}`, { 'fresh/opencode.json': text, 'fresh/local.js': 'export {}', 'fresh/dir/a.js': '1', 'fresh/dir/.git/b': '2', [`${home}/opencode.json`]: asks })),
  ...['{broken', '', '\ufeff{"permission":{"bash":"ask"}}', '[]'].map((text) => fresh(`user document ${JSON.stringify(text)}`, { [`${home}/opencode.json`]: text, 'fresh/opencode.json': documents['permissions'] as string })),
  ...scripts.map((text, i) => fresh(`script ${i}`, script(text))),
  ...Object.entries(agents).map(([id, text]) => fresh(`agent ${id}`, { [`${home}/opencode.json`]: asks, 'fresh/.opencode/agents/in/a.md': text, 'fresh/.opencode/mode/b.md': text, 'fresh/.opencode/mode/in/c.md': text })),
  ...Object.entries(agents).map(([id, text]) => fresh(`user agent ${id}`, { [`${home}/agents/a.md`]: text.replaceAll('allow', 'ask').replace('true', 'false'), 'fresh/opencode.json': documents['permissions'] as string })),
  fresh('levels', { 'fresh/opencode.json': '{"plugin":["a"]}', 'fresh/in/opencode.jsonc': '{"plugin":["b"]}', 'fresh/in/.opencode/opencode.json': '{"plugin":["c"]}', 'fresh/.opencode/plugins/d/index.ts': 'x' }, [], '/p/fresh/in'),
  fresh('links', { 'fresh/opencode.json': '-> nothing', 'fresh/opencode.jsonc': '-> /p/else.json', 'fresh/.opencode/plugin/x.ts': '-> gone', 'fresh/.opencode/plugin/y.ts': '-> /p/else.json', 'fresh/.opencode/plugin/z': '-> /p/folder', 'folder/in.js': '1', 'folder/far': '-> /p/home', 'else.json': '{"plugin":["q"]}', 'fresh/.opencode/agents/loop.md': '-> loop.md' }),
  ...['gitdir: /p/repo/.git/worktrees/w\n', 'gitdir:/p/repo/.git/worktrees/w', 'nothing', 'gitdir: /p/gone', 'gitdir: ../repo/.git/worktrees/w\r\n'].map((text) => fresh(`worktree ${JSON.stringify(text)}`, { 'repo/.git/worktrees/w/commondir': '../..\n', 'repo/.git/worktrees/w/gitdir': '/p/fresh/.git\n', 'repo/opencode.json': '{"plugin":["a"]}', 'fresh/.git': text, 'fresh/opencode.json': '{"plugin":["a"],"permission":{"bash":"allow"}}' })),
  saved('made', {}, [post(`/api/config/mcp/made${at}`, { ...local('x'), scope: 'project' }), patch(`/api/config/mcp/made${at}`, { disabled: true }), patch(`/api/config/mcp/made${at}`, { disabled: false }), patch(`/api/config/mcp/made${at}`, { command: ['y', 'z'], environment: { A: 'b' } }), patch(`/api/config/mcp/made${at}`, { timeout: 5 }), del(`/api/config/mcp/made${at}`)]),
  saved('untrusted', { off: local('x', { disabled: true }), on: local('y') }, [patch(`/api/config/mcp/off${at}`, { disabled: false }), patch(`/api/config/mcp/off${at}`, { command: ['q'] }), patch(`/api/config/mcp/on${at}`, { command: ['q'] }), patch(`/api/config/mcp/on${at}`, { disabled: true }), post(`/api/config/mcp/new${at}`, { ...local('n'), scope: 'project' })]),
  fresh('approved', { 'fresh/opencode.json': documents['mcp'] as string }, [
    get(ask('/p/fresh')), post('/api/opencode/trust', { directory: '/p/fresh', fingerprint: '<shown fingerprint>' }), ...both('/p/fresh'),
    post('/api/opencode/trust?activation=true', { directory: '/p/fresh', fingerprint: '<shown fingerprint>' }), ...both('/p/fresh'), post('/api/opencode/trust', { directory: '/p/fresh', fingerprint: '<shown fingerprint>' }),
  ]),
  { id: 'trust approved server', files: { 'project/.opencode/opencode.json': JSON.stringify({ mcp: { off: local('x', { disabled: true }), on: local('y'), far: { type: 'remote', url: 'https://x.invalid' } } }) }, steps: [
    get(ask('/p/project')), post('/api/opencode/trust', { directory: '/p/project', fingerprint: '<shown fingerprint>' }), patch(`/api/config/mcp/off${at}`, { disabled: false }), patch(`/api/config/mcp/on${at}`, { command: ['q'] }), ...both(),
    patch(`/api/config/mcp/on${at}`, { disabled: true }), ...both(), patch(`/api/config/mcp/on${at}`, { disabled: false }), ...both(), patch(`/api/config/mcp/far${at}`, { url: 'https://y.invalid/{env:K}' }), ...both(), post(`/api/config/mcp/new${at}`, { ...local('n'), scope: 'project' }), ...both(), post(`/api/config/mcp/mine${at}`, local('n')), ...both(),
  ] },
  // Each has a folder of its own: the old server remembers what it thought of a folder.
  ...[{ 'opencode.json': '{"plugin":["a"]}' }, { 'opencode.json': JSON.stringify({ mcp: { off: local('x', { disabled: true }) } }) }, {}].map((files, i): Scene => ({ id: `trust stops OpenCode ${i}`, files: { [`link${i}`]: `-> /p/paused${i}`, [`paused${i}/`]: '', ...Object.fromEntries(Object.entries(files).map(([name, text]) => [`paused${i}/${name}`, text])) }, steps: i === 2 ? [get('/api/provider?location%5Bdirectory%5D=%2Fp%2Fpaused2')] : (['owner', 'device', 'hub'] as const).flatMap((who): Step[] => [
    ...['/api/provider', '/api/model', '/api/integration', '/api/agent', '/api/command', '/api/skill', '/api/mcp', '/api/experimental/mcp', '/api/credential', '/api/config', '/api/health'].map((target) => get(`${target}?location%5Bdirectory%5D=%2Fp%2Fpaused${i}`, { who })),
    get(`/api/provider?directory=%2Fp%2Fpaused${i}`, { who }), get('/api/provider', { who, headers: { 'x-opencode-directory': `/p/paused${i}` } }), get('/api/provider', { who, headers: { 'x-opencode-directory': `/p/link${i}` } }), get('/api/provider', { who, headers: { 'x-opencode-directory': '/p/none' } }), get(`/api/provider/some?location%5Bdirectory%5D=%2Fp%2Fpaused${i}`, { who }),
    post(`/api/experimental/mcp/off/connect?location%5Bdirectory%5D=%2Fp%2Fpaused${i}`, undefined, { who }), post(`/api/experimental/mcp/none/connect?location%5Bdirectory%5D=%2Fp%2Fpaused${i}`, undefined, { who }), post(`/api/experimental/mcp/off/disconnect?location%5Bdirectory%5D=%2Fp%2Fpaused${i}`, undefined, { who }), post(`/api/integration/some/connect/oauth?location%5Bdirectory%5D=%2Fp%2Fpaused${i}`, {}, { who }), post(`/api/integration/some/connect/key?location%5Bdirectory%5D=%2Fp%2Fpaused${i}`, { key: 'k' }, { who }),
    patch(`/api/config/mcp/off?directory=%2Fp%2Fpaused${i}`, { disabled: false }, { who }), patch('/api/config/mcp/off', { disabled: false }, { who, headers: { 'x-opencode-directory': `/p/link${i}` } }), patch(`/api/config/mcp/off?directory=%2Fp%2Fpaused${i}`, { timeout: 5 }, { who }),
  ]) })),
  { id: 'trust store', files: { 'data/opencode-trust.json': '{broken', 'fresh/opencode.json': '{"plugin":["a"]}' }, steps: [...both('/p/fresh'), ...both()] },
  { id: 'trust store version', files: { 'data/opencode-trust.json': '{"version":2,"seeded":true,"repositories":{}}' }, steps: both() },
];

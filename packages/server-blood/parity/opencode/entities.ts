// Agents, commands, MCP servers and snippets: every address with files it finds, changes and refuses.
import type { Json } from '../model.ts';
import { del, get, patch, post, type Scene, type Step } from './scenes.ts';

const home = 'home/.config/opencode';
const at = '?directory=%2Fp%2Fproject';
const names = ['plain', 'in/folder', 'with space', 'тест', 'a.b', 'UPPER', '-dash', '_under', 'x'.repeat(200), '..', '.', 'a/../b', '/abs', 'back\\slash', 'nul\0', '%', 'build', 'config', 'permissions', '__proto__', 'constructor', "quote'\"", 'new\nline', ' lead', 'trail ', 'a//b', 'a/'];
const path = (kind: string, name: string) => `/api/config/${kind}/${encodeURIComponent(name)}`;
const odd: Json[] = [null, 0, true, '', 'text', [], [1], {}, { a: { b: [null] } }, -1.5, 1e21, 'line\nbreak: "x" #c', '- dash', '{{var}}', 'true', '12', '~', '2024-01-01', ' lead ', '\ttab', 'рядок', '🙂', "it's", '"q"', '@x', '!tag', '&a', '*a', '%p', '`b`', 'a: b', 'a #b', 'x'.repeat(200), 'two words '.repeat(20)];
const raws: [string, string?][] = [['', undefined], ['{', undefined], ['null', undefined], ['[]', undefined], ['"x"', undefined], ['1', undefined], ['{"scope":"user","scope":"project"}', undefined], ['{}', 'text/plain'], ['a=1', 'application/x-www-form-urlencoded'], ['{"description":"x"}', 'application/json; charset=utf-8'], ['\ufeff{"description":"bom"}', undefined]];
const broken = (target: string, methods: ('POST' | 'PATCH' | 'DELETE')[]): Step[] => methods.flatMap((method) => [{ method, target }, ...raws.map(([raw, type]): Step => ({ method, target, raw, ...(type ? { headers: { 'content-type': type } } : {}) }))]);

const agentMd = `---
description: "Reviews: changes"
mode: subagent
model: stub/alpha#high
temperature: 0.2
top_p: 0.9
tools:
  write: false
  bash: true
permission:
  edit: deny
  bash:
    "git *": allow
    "*": ask
color: "#ff0000"
steps: 5
hidden: true
disable: false
custom:
  nested: [1, two]
---

You review.

Second paragraph.
`;
const agentNew = `---
name: declared
description: New shape
mode: primary
system: ignored
permissions:
  - action: edit
    resource: "*"
    effect: deny
request:
  body:
    temperature: 0.5
  headers:
    x-one: "1"
---
Body
`;
const agentJson = JSON.stringify({ $schema: 'https://opencode.ai/config.json', agent: { legacy: { description: 'old', prompt: '{file:./prompts/legacy.md}', tools: { bash: false }, permission: { edit: 'ask' } }, second: { mode: 'primary', model: 'stub/alpha' } }, agents: { modern: { description: 'new', system: 'Hi', permissions: [{ action: 'bash', resource: 'rm *', effect: 'deny' }] }, off: { disabled: true, description: 'gone' }, 'in/folder': { description: 'deep' } }, permission: { edit: 'allow', bash: { '*': 'ask' } }, permissions: [{ action: 'webfetch', resource: '*', effect: 'deny' }] }, null, 2);
const jsonc = `{
  // keep this comment
  "agents": {
    "modern": { "description": "commented" /* inside */, "mode": "all", },
  },
  "mcp": { "docs": { "type": "remote", "url": "https://docs.invalid/mcp", }, },
  "command": { "go": { "template": "Go $ARGUMENTS", }, },
}
`;
const agentFiles = {
  [`${home}/agents/full.md`]: agentMd, [`${home}/agent/new.md`]: agentNew, [`${home}/agents/in/folder2.md`]: agentMd, [`${home}/agents/empty.md`]: '', [`${home}/agents/nofront.md`]: 'Just a prompt\n', [`${home}/agents/bad.md`]: '---\ndescription: [unclosed\n---\nBody\n', [`${home}/agents/crlf.md`]: agentMd.replaceAll('\n', '\r\n'),
  [`${home}/agents/off.md`]: '---\ndisabled: true\ndescription: Off here\n---\n', [`${home}/modes/mode1.md`]: '---\ndescription: a mode\n---\nX', 'project/.opencode/agents/full.md': agentMd.replace('Reviews', 'Project reviews'), 'project/.opencode/agents/local.md': agentNew.replace('name: declared\n', ''),
  'project/.opencode/mode/mode2.md': 'mode two', [`${home}/opencode.json`]: agentJson, [`${home}/prompts/legacy.md`]: 'From a file\n', 'project/opencode.json': JSON.stringify({ agents: { modern: { description: 'project wins' }, mine: { description: 'mine', request: { body: { temperature: 1 } } } } }, null, 2),
};
const known = ['full', 'declared', 'new', 'in/folder2', 'empty', 'nofront', 'bad', 'crlf', 'off', 'mode1', 'mode2', 'local', 'legacy', 'second', 'modern', 'in/folder', 'mine', 'build', 'plan', 'general', 'explore', 'nothing'];
const agentReads = (name: string, where: string) => ['', '/config', '/permissions'].map((tail) => get(`${path('agents', name)}${tail}${where}`));
const agentPatch: Json[] = [{}, { description: 'changed' }, { description: null }, { mode: 'all' }, { mode: 'wrong' }, { model: 'stub/beta' }, { model: null }, { model: 'noslash' }, { variant: null }, { variant: 'high' }, { prompt: 'New prompt' }, { prompt: null }, { system: 'Sys' }, { prompt: '' }, { temperature: 1 }, { temperature: null }, { top_p: null }, { tools: { bash: true } }, { tools: null },
  { permission: 'allow' }, { permission: { edit: 'ask', bash: { 'x *': 'deny' } } }, { permissions: [] }, { permissions: [{ action: 'edit', resource: 'src/*', effect: 'allow' }] }, { permissions: null }, { disable: true }, { disabled: true }, { disabled: false }, { hidden: false }, { steps: 3 }, { maxSteps: 4 }, { color: null }, { color: 'red' }, { custom: { deep: [1] } }, { custom: null }, { scope: 'project', description: 'x' }, { options: { a: 1 } }, { request: { body: { seed: 1 } } }, { request: null }, { name: 'other' },
  { overrideRevision: 'wrong', description: 'x' }, { overrideRevision: 'none', description: 'x' }, { overrideRevision: null, description: 'x' }, { expectedRevision: 'wrong', description: 'x' }, { removeIfEmpty: true }, { inherited: { description: 'changed' }, description: 'changed', overrideRevision: 'none' }];
const agents = (): Scene[] => [
  { id: 'agents read', files: agentFiles, steps: [...known.flatMap((name) => [...agentReads(name, ''), ...agentReads(name, at)]), get('/api/config/disabled-agents'), get(`/api/config/disabled-agents${at}`)] },
  { id: 'agents read jsonc', files: { [`${home}/opencode.jsonc`]: jsonc, 'project/.opencode/opencode.jsonc': jsonc.replace('commented', 'project') }, steps: [...agentReads('modern', ''), ...agentReads('modern', at), patch(path('agents', 'modern'), { description: 'kept' }), patch(path('agents', 'modern') + at, { description: 'kept' }), del(path('agents', 'modern')), get('/api/config/mcp'), get('/api/config/mcp/docs'), get('/api/config/commands/go/config')] },
  ...['{', '[]', 'null', '""', '{"agents":[]}', '{"agents":{"x":null}}', '{"agents":{"x":"text"}}', '{"agent":5}'].map((text): Scene => ({ id: `agents over a strange file ${text}`, files: { [`${home}/opencode.json`]: text }, steps: [...agentReads('x', ''), get('/api/config/disabled-agents'), post(path('agents', 'fresh'), { description: 'd' }), patch(path('agents', 'x'), { description: 'd' }), del(path('agents', 'x'))] })),
  { id: 'agents names', steps: names.flatMap((name) => [...agentReads(name, ''), post(path('agents', name), { description: 'n', prompt: 'P' }), ...agentReads(name, ''), patch(path('agents', name), { description: 'm' }), del(path('agents', name)), del(path('agents', name))]) },
  ...(['user', 'project', 'global', null, 7] as Json[]).map((scope): Scene => ({ id: `agents create with scope ${JSON.stringify(scope)}`, steps: [post(path('agents', 'made'), { scope, description: 'd', mode: 'subagent', prompt: 'P' }), post(path('agents', 'made') + at, { scope, description: 'd', mode: 'subagent', prompt: 'P' }), post(path('agents', 'made') + at, { scope, description: 'again' }), ...agentReads('made', at), del(path('agents', 'made') + at, { scope }), del(path('agents', 'made'), { scope })] })),
  ...['description', 'mode', 'model', 'prompt', 'system', 'temperature', 'permission', 'permissions', 'tools', 'steps', 'color', 'hidden', 'disable', 'custom', 'request'].map((field): Scene => ({ id: `agents create field ${field}`, steps: odd.flatMap((value, i) => [post(path('agents', `f${i}`), { [field]: value }), get(`${path('agents', `f${i}`)}/config`)]) })),
  ...known.slice(0, 18).map((name): Scene => ({ id: `agents change ${name}`, files: agentFiles, steps: agentPatch.slice(0, 20).map((body) => patch(path('agents', name) + at, body)) })),
  ...['full', 'modern', 'legacy', 'build'].flatMap((name) => agentPatch.map((body, i): Scene => ({ id: `agents change ${name} by ${i}`, files: agentFiles, steps: [patch(path('agents', name), body), get(`${path('agents', name)}/config`), patch(path('agents', name) + at, body), get(`${path('agents', name)}/config${at}`)] }))),
  ...known.map((name): Scene => ({ id: `agents delete ${name}`, files: agentFiles, steps: [del(path('agents', name) + at), del(path('agents', name) + at, { scope: 'user' }), del(path('agents', name) + at, { scope: 'project' }), del(path('agents', name)), ...agentReads(name, at)] })),
  { id: 'agents bodies', steps: broken(path('agents', 'raw'), ['POST', 'PATCH', 'DELETE']) },
  { id: 'agents project without a folder', steps: [post(path('agents', 'p'), { scope: 'project' }), del(path('agents', 'p'), { scope: 'project' }), post(path('commands', 'p'), { scope: 'project' }), del(path('commands', 'p'), { scope: 'project' }), post(path('mcp', 'p'), { scope: 'project' })] },
];

const commandMd = '---\ndescription: Ship it\nagent: build\nmodel: stub/alpha\nsubtask: true\nextra: 1\n---\nShip $ARGUMENTS with !`git status` and @file\n';
const commandFiles = { [`${home}/commands/ship.md`]: commandMd, [`${home}/command/old.md`]: 'Only text', [`${home}/commands/deep/er.md`]: commandMd, 'project/.opencode/commands/ship.md': commandMd.replace('Ship it', 'Project ship'), 'project/.opencode/command/local.md': commandMd, [`${home}/commands/bad.md`]: '---\na: [\n---\nx',
  [`${home}/opencode.json`]: JSON.stringify({ command: { legacy: { template: 'T', description: 'old', agent: 'plan' } }, commands: { modern: { template: 'M', subtask: false }, 'a/b': { template: '{file:./t.md}' } } }, null, 2), [`${home}/t.md`]: 'from file' };
const commandNames = ['ship', 'old', 'deep/er', 'local', 'bad', 'legacy', 'modern', 'a/b', 'init', 'nothing'];
const commandBodies: Json[] = [{}, { template: 'New' }, { template: '' }, { template: null }, { description: 'd' }, { description: null }, { agent: 'plan' }, { agent: null }, { model: 'stub/beta' }, { model: null }, { subtask: false }, { subtask: null }, { scope: 'user', template: 'x' }, { extra: { a: 1 } }, { prompt: 'x' }, { name: 'other' }, { template: 'multi\n\nline\n' }, { variant: 'high' }];
const commands = (): Scene[] => [
  { id: 'commands read', files: commandFiles, steps: [...commandNames.flatMap((name) => ['', at].flatMap((where) => [get(path('commands', name) + where), get(`${path('commands', name)}/config${where}`)])), get('/api/config/command-configs'), get(`/api/config/command-configs${at}&name=ship&name=bad&name=nothing&name=modern`), get('/api/config/command-configs?name=ship'), get('/api/config/command-configs?name=..'), get('/api/config/command-configs?name='), get('/api/config/command-configs?name[]=ship'), get('/api/config/command-configs?name[a]=ship'), get(`/api/config/command-configs?${Array.from({ length: 501 }, (_, i) => `name=n${i}`).join('&')}`), get(`/api/config/command-configs?${Array.from({ length: 21 }, (_, i) => `name=n${i}`).join('&')}`)] },
  { id: 'commands names', steps: names.flatMap((name) => [post(path('commands', name), { template: 'T', description: 'n' }), get(path('commands', name)), get(`${path('commands', name)}/config`), patch(path('commands', name), { description: 'm' }), del(path('commands', name)), del(path('commands', name))]) },
  ...(['user', 'project', 'global', null] as Json[]).map((scope): Scene => ({ id: `commands create with scope ${JSON.stringify(scope)}`, steps: [post(path('commands', 'made'), { scope, template: 'T' }), post(path('commands', 'made') + at, { scope, template: 'T' }), post(path('commands', 'made') + at, { scope, template: 'again' }), get(path('commands', 'made') + at), del(path('commands', 'made') + at, { scope }), del(path('commands', 'made'), { scope })] })),
  ...['description', 'template', 'agent', 'model', 'subtask', 'extra'].map((field): Scene => ({ id: `commands create field ${field}`, steps: odd.flatMap((value, i) => [post(path('commands', `f${i}`), { template: 'T', [field]: value }), get(`${path('commands', `f${i}`)}/config`)]) })),
  ...commandNames.flatMap((name) => commandBodies.map((body, i): Scene => ({ id: `commands change ${name} by ${i}`, files: commandFiles, steps: [patch(path('commands', name) + at, body), patch(path('commands', name), body), get(`${path('commands', name)}/config${at}`)] }))),
  ...commandNames.map((name): Scene => ({ id: `commands delete ${name}`, files: commandFiles, steps: [del(path('commands', name) + at), del(path('commands', name) + at), del(path('commands', name)), get(path('commands', name) + at)] })),
  { id: 'commands bodies', steps: broken(path('commands', 'raw'), ['POST', 'PATCH', 'DELETE']) },
];

const mcpFile = JSON.stringify({ mcp: { old: { type: 'local', command: ['node', 'x.js'], environment: { KEY: 'not-a-key' }, enabled: true, timeout: 5 }, web: { type: 'remote', url: 'https://docs.invalid/mcp', headers: { Authorization: 'Bearer not-a-key' }, oauth: { clientId: 'c', clientSecret: 'not-a-key' } }, noauth: { type: 'remote', url: 'https://a.invalid', oauth: false, enabled: false }, servers: { grouped: { type: 'local', command: ['a'], disabled: true, codemode: false } }, timeout: 9 } }, null, 2);
const mcpFiles = { [`${home}/opencode.json`]: mcpFile, 'project/opencode.json': JSON.stringify({ mcp: { web: { type: 'remote', url: 'https://project.invalid' }, servers: { mine: { type: 'remote', url: 'http://localhost:1' } } } }, null, 2) };
const mcpBodies: Json[] = [{}, { type: 'local', command: ['node', 'a b'] }, { type: 'local', command: 'node x' }, { type: 'local', command: [] }, { type: 'local' }, { type: 'remote', url: 'https://new.invalid/mcp' }, { type: 'remote', url: 'nope' }, { type: 'remote' }, { type: 'other' }, { type: 'remote', url: 'https://new.invalid', headers: { A: 'b' }, oauth: {} }, { type: 'remote', url: 'https://new.invalid', oauth: false }, { type: 'remote', url: 'https://new.invalid', oauth: { clientId: 'x', scope: 's' } }, { type: 'remote', url: 'https://new.invalid', headers: null },
  { type: 'local', command: ['x'], environment: { A: 'b', C: '' } }, { type: 'local', command: ['x'], environment: null }, { type: 'local', command: ['x'], cwd: '/p/other' }, { disabled: true }, { disabled: false }, { enabled: false }, { enabled: true }, { enabled: 'x' }, { timeout: 30000 }, { timeout: null }, { timeout: 'x' }, { timeout: { startup: 1, tool: 2 } }, { codemode: true }, { codemode: null }, { extra: 1 }, { url: null }, { name: 'renamed' }];
const mcps = (): Scene[] => [
  { id: 'mcp read', files: mcpFiles, steps: ['/api/config/mcp', '/api/config/machine-mcp'].flatMap((base) => ['', at].flatMap((where) => [get(base + where), ...['old', 'web', 'noauth', 'grouped', 'mine', 'servers', 'timeout', 'none'].map((name) => get(`${base}/${name}${where}`)), get(base + where, { who: 'hub' }), get(`${base}/web${where}`, { who: 'hub' }), get(`${base}/old${where}`, { who: 'hub' }), get(base + where, { who: 'device' })])) },
  { id: 'mcp names', steps: names.flatMap((name) => [post(path('mcp', name), { type: 'remote', url: 'https://n.invalid' }), get(path('mcp', name)), patch(path('mcp', name), { disabled: true }), del(path('mcp', name)), del(path('mcp', name))]) },
  ...mcpBodies.map((body, i): Scene => ({ id: `mcp create ${i}`, steps: [post(path('mcp', 'made'), body), get(path('mcp', 'made')), post(path('mcp', 'made') + at, { ...(body as object), scope: 'project' }), get(`/api/config/mcp${at}`), post(path('mcp', 'made'), { ...(body as object), scope: 'wrong' })] })),
  ...['old', 'web', 'grouped', 'noauth', 'none'].flatMap((name) => mcpBodies.map((body, i): Scene => ({ id: `mcp change ${name} by ${i}`, files: mcpFiles, steps: [patch(path('mcp', name) + at, body), get(path('mcp', name) + at), patch(path('mcp', name), body, { who: 'hub' }), get(path('mcp', name)), patch(path('mcp', name) + at, body, { who: 'device' })] }))),
  ...['old', 'web', 'grouped', 'mine', 'none'].map((name): Scene => ({ id: `mcp delete ${name}`, files: mcpFiles, steps: [del(path('mcp', name) + at), del(path('mcp', name) + at), del(path('mcp', name)), get(`/api/config/mcp${at}`)] })),
  ...['{', '[]', '{"mcp":[]}', '{"mcp":{"x":null,"y":"s"}}', '{"mcp":5}', '{"mcp":{"servers":[]}}'].map((text): Scene => ({ id: `mcp over a strange file ${text}`, files: { [`${home}/opencode.json`]: text }, steps: [get('/api/config/mcp'), get('/api/config/mcp/x'), post(path('mcp', 'z'), { type: 'local', command: ['a'] }), patch(path('mcp', 'x'), { disabled: true }), del(path('mcp', 'x'))] })),
  { id: 'mcp bodies', steps: broken(path('mcp', 'raw'), ['POST', 'PATCH', 'DELETE']) },
];

const snippetFiles = { [`${home}/snippet/hello.md`]: '---\naliases: [hi, hey]\ndescription: Greets\n---\nHello #name and #hello', [`${home}/snippet/name.md`]: 'World', [`${home}/snippet/loop.md`]: 'A #loop', [`${home}/snippet/one.md`]: '---\nalias: uno\n---\n<prepend>before</prepend>mid<append>after</append>', 'project/.opencode/snippet/hello.md': '---\naliases: "salut"\n---\nProject hello', 'project/.opencode/snippet/mine.md': 'Mine #name', [`${home}/snippet/bad.md`]: '---\na: [\n---\nbad', [`${home}/snippet/readme.txt`]: 'no' };
const snippetNames = ['hello', 'hi', 'name', 'loop', 'one', 'uno', 'mine', 'bad', 'none', 'HELLO', 'salut'];
const texts: Json[] = ['#hello', 'say #hi now #name.', '#HELLO', '#loop', '#one text', '##name', '\\#name', '`#name`', '```\n#name\n```', '#none #name', 'a#name', '#name#name', '#mine', '', '#uno', '#skill(x)', '#bad', '#', '# name'];
const snippets = (): Scene[] => [
  { id: 'snippets read', files: snippetFiles, steps: ['', at].flatMap((where) => [get(`/api/config/snippets${where}`), ...snippetNames.map((name) => get(path('snippets', name) + where)), ...texts.flatMap((text) => [post(`/api/config/snippets/expand${where}`, { text }), post(`/api/config/snippets/expand${where}`, { content: text })])]) },
  { id: 'snippets expand bodies', files: snippetFiles, steps: [...odd.flatMap((value) => [post('/api/config/snippets/expand', { text: value }), post('/api/config/snippets/expand', { content: value })]), ...broken('/api/config/snippets/expand', ['POST'])] },
  { id: 'snippets names', steps: names.flatMap((name) => [post(path('snippets', name), { content: 'C' }), get(path('snippets', name)), patch(path('snippets', name), { content: 'D' }), del(path('snippets', name)), del(path('snippets', name))]) },
  ...(['global', 'project', 'user', 7, null] as Json[]).map((scope): Scene => ({ id: `snippets create with scope ${JSON.stringify(scope)}`, steps: [post(path('snippets', 'made'), { scope, content: 'C', aliases: ['m'] }), post(path('snippets', 'made') + at, { scope, content: 'C', description: 'd' }), post(path('snippets', 'made') + at, { scope, content: 'again' }), get(`/api/config/snippets${at}`), del(path('snippets', 'made') + at), del(path('snippets', 'made'))] })),
  ...['content', 'aliases', 'description', 'name'].map((field): Scene => ({ id: `snippets field ${field}`, files: snippetFiles, steps: odd.flatMap((value, i) => [post(path('snippets', `f${i}`), { content: 'C', [field]: value }), patch(path('snippets', 'name'), { [field]: value }), get('/api/config/snippets')]) })),
  { id: 'snippets change', files: snippetFiles, steps: [patch(path('snippets', 'hello'), { name: 'renamed' }), patch(path('snippets', 'renamed'), { aliases: ['a', 'b', 'a', ''] }), patch(path('snippets', 'renamed'), { aliases: [] }), patch(path('snippets', 'renamed'), { name: 'name' }), patch(path('snippets', 'renamed'), { description: '' }), patch(path('snippets', 'hello') + at, { content: 'x', name: 'Other Name' }), patch(path('snippets', 'none'), { content: 'x' }), patch(path('snippets', 'bad'), { content: 'x' }), del(path('snippets', 'one')), del(path('snippets', 'mine') + at), del(path('snippets', 'mine')), get('/api/config/snippets')] },
  { id: 'snippets bodies', steps: broken(path('snippets', 'raw'), ['POST', 'PATCH', 'DELETE']) },
];
export const entities = (): Scene[] => [...agents(), ...commands(), ...mcps(), ...snippets()];

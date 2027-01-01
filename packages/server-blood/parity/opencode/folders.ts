// The folder a request names: which ones are open, how they may be written and what a wrong one answers.
import { get, type Scene, type Step } from './scenes.ts';

const agent = '---\ndescription: From here\n---\nPrompt\n';
const files = { 'other/.opencode/agents/one.md': agent, 'project/.opencode/agents/one.md': agent.replace('here', 'the project'), 'home/.config/opencode/agents/one.md': agent.replace('here', 'home'),
  'home/work/.opencode/agents/one.md': agent.replace('here', 'home work'), 'other/file.txt': 'x', 'other/link': '-> /p/project', 'other/broken': '-> /p/none', 'my app (1)/.opencode/agents/one.md': agent, 'тека/.opencode/agents/one.md': agent };
const named = ['/p/other', '/p/project', '/p/home', '/p/home/work', '/p', '/', '/p/none', '/p/other/file.txt', '/p/other/link', '/p/other/broken', '/p/other/', '/p/other/../project', '//p//other', 'other', '.', '~', '~/work', '~work', '"/p/other"', "'/p/other'", ' /p/other ', '',
  ' ', '/p/my app (1)', '/p/тека', '/nodes/aaaaaaaaaaaa/p/other', '/nodes', '/spaces/abc/app', '/p/data', '/root', 'C:\\work', '/p/other\\x', 'null', 'undefined', `/p/${'a'.repeat(300)}`, '/p/%6fther'];
const reads = ['/api/config/agents/one', '/api/config/agents/one/config', '/api/config/commands/one', '/api/config/disabled-agents', '/api/config/command-configs?name=one', '/api/config/mcp', '/api/config/mcp/one', '/api/config/machine-mcp', '/api/config/snippets', '/api/config/plugins', '/api/config/machine-plugins',
  '/api/config/plugins/registry', '/api/config/skills', '/api/config/skills/catalog', '/api/config/websearch', '/api/config/mcp-apps', '/api/config/skill-mcp', '/api/config/video-model', '/api/behavior/agents-md', '/api/behavior/settings', '/api/config/settings',
  '/api/provider/stub/source', '/api/provider/stub/source/machine', '/api/provider/stub/removal-check', '/api/provider/disabled', '/api/provider/stub/labels/machine', '/api/config/opencode-resolution', '/api/config/external-opencode-plugin', '/api/opencode/health', '/api/opencode/version', '/api/opencode/trust'];
const add = (target: string, query: string) => `${target}${target.includes('?') ? '&' : '?'}${query}`;
const uri = (folder: string) => ({ 'x-opencode-directory': encodeURIComponent(folder), 'x-opencode-directory-encoding': 'uri' });
const forms = (target: string, folder: string): Step[] => [
  get(add(target, `directory=${encodeURIComponent(folder)}`)),
  get(target, { headers: uri(folder) }),
  ...(/^[\x21-\x7e][\x20-\x7e]*$/.test(folder) ? [get(target, { headers: { 'x-opencode-directory': folder } })] : []),
];

export const folders = (): Scene[] => [
  { id: 'folder spellings', files, steps: named.flatMap((folder) => forms('/api/config/agents/one', folder)) },
  { id: 'folder spellings of a required folder', files, steps: named.flatMap((folder) => forms('/api/provider/stub/source', folder)) },
  ...reads.map((target) => ({ id: `folder of ${target}`, files, steps: [get(target), ...['/p/other', '/p/home', '/p/none', '/p/other/file.txt', '/p/other/link', '/nodes/aaaaaaaaaaaa/p/other', ''].flatMap((folder) => forms(target, folder)),
    get(add(target, 'machineOnly=1')), get(add(target, 'machineOnly=1&directory=%2Fp%2Fother')), get(add(target, 'directory=%2Fp%2Fnone'), { headers: uri('/p/other') }), get(add(target, 'directory=%2Fp%2Fother'), { headers: uri('/p/none') }),
    get(add(target, 'directory=%2Fp%2Fother&directory=%2Fp%2Fnone')), get(add(target, 'directory[]=%2Fp%2Fother')), get(add(target, 'location[directory]=%2Fp%2Fother')), get(add(target, 'extra=1'))] })),
  { id: 'folder by caller', files, steps: (['none', 'device', 'hub'] as const).flatMap((who) => reads.flatMap((target) => [get(target, { who }), get(add(target, 'directory=%2Fp%2Fother'), { who }), get(target, { who, headers: uri('/p/none') })])) },
];

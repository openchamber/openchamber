// What windows are told when something changes, on every channel they listen to. The socket is always
// open; these scenes open the two event streams beside it, because an event on the wrong channel is
// either lost for some windows or heard twice by others. reports/events.md lists the events.
import type { Json } from '../../model.ts';
import { dropped, granted, installed } from '../../scm/guest.ts';
import { credentials } from '../../scenes/providers.ts';
import { offer as hostOffer } from '../../scenes/scm-ext-hosts.ts';
import { offer as trackerOffer } from '../../scenes/scm-ext-trackers.ts';
import type { Ask, Scene, Step } from '../play.ts';

const S = 'ses_scene0001';
const FAR = 'ses_scene0002';
const AUTO = { providerID: 'openchamber', id: 'auto' };
const chat = (id = S, directory = '/p/project') => ({ do: 'chat' as const, chat: { id, title: 'Scene', directory, agent: 'build', model: { providerID: 'stub', id: 'alpha' }, time: { created: 1700000000000, updated: 1700000000000 } } });
const ask = (method: string, path: string, body?: Json, more: Partial<Ask> = {}): Ask => ({ method, path, ...(body === undefined ? {} : { body }), ...more });
const all: Step[] = [{ stream: 'control', path: '/api/openchamber/events' }, { stream: 'notices', path: '/api/notifications/stream' }, { stream: 'phone', path: '/api/openchamber/events', as: 'device' }, { sleep: 500 }];
const slow = (...steps: Step[]): Step[] => steps.flatMap((step) => [step, { sleep: 900 }]);
const scene = (name: string, steps: Step[], more: Partial<Scene> = {}): Scene => ({ id: `changes-${name}`, chats: [chat()], steps: [...all, ...slow(...steps)], ...more });

const model = (modelID: string) => ({ providerID: 'stub', modelID });
const control = (action: string, input: Json) => ask('POST', '/api/openchamber/control', { action, input });
// The old server tells windows of worktrees once any Git address was asked, which an open window does first.
const window = ask('GET', '/api/git/check?directory=/p/project');
const byAgent = (action: string, input: Record<string, Json>, more: Partial<Ask> = {}): Step => ask('POST', '/api/openchamber/agent-tool', { tool: 'openchamber', input: { action, ...input }, sessionID: FAR, contextDirectory: '/p/other', callID: 'call_scene1' }, { as: 'none', headers: { authorization: 'Bearer {{agentToken}}' }, ...more });
const category = (name: string, more: Record<string, Json> = {}): Json => ({ builtin: false, name, description: `Work of ${name}`, model: model('alpha'), variant: null, agent: null, ...more });
const routes: Record<string, Json> = { 'data/routing.json': { version: 1, enabled: true, fallback: { model: model('alpha'), variant: null }, minConfidence: 0.5, preserveCache: false, categories: {
  trivial: { builtin: true, deleted: true }, research: { builtin: true, deleted: true }, implement: { builtin: true, deleted: true }, small: category('Small'), large: category('Large', { variant: 'high' }) } } };
const judge: Record<string, Json> = { ...routes,
  'data/classification.json': { version: 1, source: 'custom' },
  'data/classifier-endpoint.json': { version: 1, endpoint: { url: 'http://127.0.0.1:STUB/classify', model: 'judge', key: 'scene-key' } },
};
const says = (answers: Json, status = 200): Step => ({ opencode: { do: 'answer', match: 'POST /classify', status, times: 1, body: { answers } } });
const picks = (choice: string, confidence = 0.9) => says({ category: { choice, confidence } });
const pickAuto: Step = ask('POST', `/api/session/${S}/model`, { model: AUTO });
const say = (text: string): Step[] => [ask('POST', `/api/session/${S}/prompt`, { text }), { sleep: 400 }, { opencode: { do: 'end', id: S, text: 'Done.' } }, { sleep: 2200 }];

const memory = (id: string): Json => ({ id, type: 'fact', title: 'A fact', body: 'Of use', createdAt: 1700000000000, updatedAt: 1700000000000 });
const memories = { 'data/memory.json': { version: 1, entries: [memory('mem_1'), memory('mem_2')] } };
const acme = { id: 'acme', name: 'Acme', provides: ['quota'], contributes: { quota: { providers: ['acme'] } }, rules: {} } as unknown as Parameters<typeof granted>[0];
const logins: Step[] = Object.entries(credentials([{ id: 'cred_acme', integrationID: 'acme', label: 'Work', active: true, value: { type: 'key', key: 'invented-key' } }] as never)).map(([match, body]) => ({ opencode: { do: 'answer' as const, match, status: 200, times: 99, body: body.json as never } }));
const refused: Step = { opencode: { do: 'answer', match: 'GET /api/credential', times: 99 } };
const readUsage = (providerId: string | undefined): Step => ask('POST', '/api/openchamber/agent-tool', { tool: 'openchamber_usage', input: { action: 'usage.read', ...(providerId ? { providerId } : {}) }, sessionID: S, contextDirectory: '/p/project', callID: 'call_scene1' }, { as: 'none', headers: { authorization: 'Bearer {{agentToken}}' } });
const metered = { ...acme, rules: { 'usage.read': { still: true, data: { ok: true, configured: true, usage: { windows: { weekly: { usedPercent: 40, windowSeconds: 604800, valueLabel: '40 of 100' } } } } } } } as unknown as Parameters<typeof granted>[0];
const serves = (id: string, provides: string, contributes: Record<string, Json>) => ({ id, name: 'Acme', provides: [provides], contributes, rules: {} }) as unknown as Parameters<typeof granted>[0];
const track = serves('acmetrack', 'tracker', trackerOffer()), forge = serves('acmegit', 'source-control', hostOffer());
const over = (step: { method?: string; target?: string; body?: Json }): Step => ask(step.method ?? 'GET', step.target ?? '/', step.body);

export const scenes: Scene[] = [
  scene('settings', [ask('PUT', '/api/config/settings', { showReasoningTraces: false }), ask('PUT', '/api/config/settings', { showReasoningTraces: false }), ask('PUT', '/api/config/settings', { themeId: 'flexoki-dark' })]),
  // The old server puts what is missing back on its own after such an edit. The settings group compares that.
  scene('settings-by-hand', [{ put: 'data/settings.json', text: '{"showReasoningTraces":false}' }, { sleep: 2500 }], { skip: ['settings.json', 'preferences.json'] }),
  scene('file-open', [{ put: 'project/result.md', text: '# Result' }, control('file.open', { path: '/p/project/result.md' }), control('file.open', { path: 'result.md', directory: '/p/project' }), control('file.open', { path: '/p/project/none.md' })]),
  scene('themes', [{ put: 'data/themes/mine.json', text: '{"metadata":{"id":"mine","name":"Mine","variant":"dark"}}' }, { sleep: 2500 }]),
  scene('routing-settings', [ask('PUT', '/api/routing/token', { token: 'abc' }), ask('PUT', '/api/routing/classifier', { source: 'off' }), ask('DELETE', '/api/routing/token'), ask('PUT', '/api/routing', { config: {} })]),
  scene('routing-no-classifier', [pickAuto, ...say('Fix the parser')], { files: routes }),
  scene('routing-picks', [pickAuto, picks('small'), ...say('Fix the parser'), picks('large', 0.95), ...say('Design the whole system'), picks('small', 0.1), ...say('Hm')], { files: judge }),
  scene('routing-classifier-fails', [pickAuto, says({}, 500), ...say('Fix the parser'), says({}), ...say('Fix it again')], { files: judge }),
  scene('memory-by-hand', [ask('PATCH', '/api/agent-memory/mem_1?scope=global', { title: 'Another' }), ask('DELETE', '/api/agent-memory/mem_2?scope=global'), ask('PATCH', '/api/agent-memory/none?scope=global', { title: 'x' })], { files: memories, settings: { agentMemoryToolEnabled: true } }),
  scene('folders-and-drafts', [ask('PUT', '/api/session-drafts/one', { directory: '/p/project', text: 'Later' }), ask('DELETE', '/api/session-drafts/one'),
    ask('POST', '/api/session-folders', { version: 1, foldersMap: { '/p/project': [{ id: 'f1', name: 'One', sessionIds: [S], createdAt: 1700000000000 }] }, collapsedFolderIds: [], updatedAt: 1700000000001 })]),
  scene('usage-login', [ask('PUT', '/api/environment', { variables: { CLAUDE_CONFIG_DIR: '/p/home/claude-work' } }), ask('PUT', '/api/environment', { variables: { CLAUDE_CONFIG_DIR: '/p/home/claude-work' } }), ask('PUT', '/api/environment', { variables: { CLAUDE_CONFIG_DIR: null } })]),
  ...[acme, track, forge].map((one) => scene(one === acme ? 'extension' : `extension-${one.provides[0]}`, [over(granted(one)), { sleep: 1500 }, over(dropped(one)), { sleep: 1500 }, over({ method: 'PUT', target: `/api/guests/${one.id}/enabled`, body: { enabled: true } }), { sleep: 1500 }, over(dropped(one)), { sleep: 1500 }],
    { files: Object.fromEntries(Object.entries(installed(one)).filter(([, content]) => content !== null)) as Record<string, Json>, skip: ['^guest-services/'] })),
  ...[true, false].map((fine) => scene(fine ? 'agent-reads-extension-usage' : 'agent-reads-usage-without-logins',
    [over(granted(metered)), { sleep: 1500 }, ...(fine ? logins : [refused]), ...(fine ? ['ext-acme', undefined, 'ext-none'] : ['ext-acme', 'zai-coding-plan', 'claude', 'cursor', undefined]).map(readUsage), ask('GET', '/api/quota/ext-acme')],
    { files: Object.fromEntries(Object.entries(installed(metered)).filter(([, content]) => content !== null)) as Record<string, Json>, skip: ['^guest-services/'], settings: { agentUsageToolEnabled: true } })),
  scene('chat-in-a-worktree', [window, ask('POST', '/api/openchamber/sessions', { directory: '/p/project', title: 'Empty' }), { sleep: 1500 }, ask('POST', '/api/openchamber/sessions', { directory: '/p/project', title: 'In a tree', worktree: { name: 'task-one' } }), { sleep: 3000 }, ask('POST', '/api/git/worktrees?directory=/p/project', { name: 'task-two', branchName: 'task/two', startRef: 'main' }, { keep: { tree: 'path' } }), { sleep: 3000 }, ask('DELETE', '/api/git/worktrees?directory=/p/project', { directory: '{{tree}}', deleteLocalBranch: true }), { sleep: 2000 }], { repo: [] }),
  // Agents work in a repository that is not the folder the server was started for.
  ...[
    { name: 'creates', steps: [byAgent('session.create', { title: 'Empty' }), byAgent('session.create', { title: 'In a tree', prompt: 'Hello', worktree: 'task-one' }, { keep: { tree: 'data.worktree.path' } }), byAgent('session.create', { title: 'Own', outcome: 'The parser works', authority: 'Anything here', ownWork: true, worktree: 'task-two' }), byAgent('session.create', { worktree: 'task-three', startRef: 'nowhere' })] },
    { name: 'forks', steps: [byAgent('session.fork', { sessionId: FAR, prompt: 'Go on' }), byAgent('session.send', { sessionId: S, prompt: 'Hello' }), byAgent('session.fork', { sessionId: FAR })] },
    { name: 'moves-and-names', steps: [byAgent('session.moveToWorktree', { worktree: 'moved' }), byAgent('work.name', { title: 'Login timeout' }), byAgent('work.name', { title: 'Login timeout' }), byAgent('session.moveToWorktree', {})] },
    { name: 'names-a-placeholder', steps: [ask('POST', `/api/git/worktrees?directory=${encodeURIComponent('/p/other')}`, { mode: 'new', name: 'calm-otter', branchName: 'calm-otter', generatedBranchName: 'calm-otter' }, { keep: { tree: 'path' } }),
      byAgent('session.create', { directory: '{{tree}}', title: 'There' }, { keep: { id: 'data.sessionId' } }), byAgent('work.name', { sessionId: '{{id}}', title: 'Login timeout', branch: 'fix/login-timeout' })] },
  ].map(({ name, steps }) => scene(`agent-${name}`, [window, ...steps], { bundled: true, chats: [chat(), chat(FAR, '/p/other')],
    repo: [['init', '-q', '-b', 'main', '../other'], ...['../other', '.'].flatMap((at) => [['-C', at, 'config', 'user.name', 'Scene'], ['-C', at, 'config', 'user.email', 'scene@parity.invalid']]), ['-C', '../other', 'add', '-A'], ['-C', '../other', 'commit', '-q', '-m', 'First']] })),
  scene('todos-and-terminal', [ask('PUT', `/api/session/${S}/todos`, { todos: [{ content: 'One', status: 'pending' }] }), ask('POST', '/api/terminal/create', { cwd: '/p/project', cols: 80, rows: 24 }, { keep: { shell: 'sessionId' } }), ask('DELETE', '/api/terminal/{{shell}}')]),
  scene('context-and-goal', [ask('POST', `/api/openchamber/sessions/${S}/metadata`, { patch: { openchamber: { pinned: true } } }), { opencode: { do: 'start', id: S } }, { opencode: { do: 'end', id: S, text: 'Done.' } }, { sleep: 2200 }]),
];

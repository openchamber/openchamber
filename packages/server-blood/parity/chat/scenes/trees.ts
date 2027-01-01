// Chats in their own worktree: created there, moved there and named there.
import type { Json } from '../../model.ts';
import type { Ask, Scene, Step } from '../play.ts';
import type { Control } from '../opencode.ts';

const S = 'ses_scene0001';
const at = encodeURIComponent('/p/project');
const who = [['config', 'user.name', 'Scene'], ['config', 'user.email', 'scene@parity.invalid']];
const dirty = [...who, ['rm', '-q', '--cached', 'draft.txt', 'staged.txt'], ['commit', '-q', '--amend', '-m', 'First'], ['add', 'staged.txt']];
const files = { 'project/draft.txt': 'draft\n', 'project/staged.txt': 'staged\n', 'project/sub/kept.txt': 'kept\n' };
const chat = (id = S, more: Record<string, Json> = {}): Control => ({
  do: 'chat', chat: { id, title: 'Scene', directory: '/p/project', agent: 'build', model: { providerID: 'stub', id: 'alpha' }, time: { created: 1700000000000, updated: 1700000000000 }, ...more },
});
const ctl = (action: string, input: Json, more: Partial<Ask> = {}): Ask => ({ path: '/api/openchamber/control', body: { action, input }, ...more });
const create = (body: Record<string, Json>, more: Partial<Ask> = {}): Ask => ({ path: '/api/openchamber/sessions', body: { directory: '/p/project', ...body }, ...more });
const tree = { keep: { tree: 'worktree.path' } };
const look: Step[] = [
  { path: `/api/git/worktrees?directory=${at}` }, { path: `/api/git/stashes?directory=${at}` }, { path: `/api/git/status?directory=${at}` },
  { path: '/api/git/worktrees/bootstrap-status?directory={{tree}}' }, { path: '/api/git/status?directory={{tree}}' }, { path: '/api/session-folders' },
];
const folders = (members: string[], scope = '/p/project') => ({ 'data/sessions-directories.json': { version: 1, updatedAt: 1700000000000, foldersMap: { [scope]: [{ id: 'folder-1', name: 'Work', sessionIds: members, createdAt: 1700000000000, parentId: null }] }, collapsedFolderIds: [] } });
const scene = (id: string, steps: Step[], more: Partial<Scene> = {}): Scene => ({ id, steps, bundled: true, repo: who, files, chats: [chat()], ...more });
const setup = (personal: Record<string, Json>, shared?: Record<string, Json>) => ({ [`data/projects/path_${Buffer.from('/p/project').toString('base64url')}.json`]: { version: 2, ...personal }, ...(shared ? { 'project/.openchamber/project.json': { version: 1, ...shared } } : {}) });
const move = (input: Record<string, Json>, more: Partial<Ask> = {}) => ctl('session.moveToWorktree', { sessionId: S, ...input }, more);

export const scenes: Scene[] = [
  scene('trees-create', [create({ title: 'In a tree', prompt: 'Hello', worktree: { name: 'task-one' } }, tree), ...look]),
  scene('trees-create-empty', [create({ worktree: { name: 'task-one', branchName: 'feature/one', startRef: 'main' }, setUpstream: false }, tree), ...look]),
  scene('trees-create-by-control', [ctl('session.create', { directory: '/p/project', worktree: 'task-one', branch: 'feature/one', folder: 'Work' }, tree), ...look]),
  scene('trees-create-existing-branch', [create({ worktree: { name: 'old', existingBranch: 'old' } }, tree), ...look, create({ worktree: { name: 'none', existingBranch: 'missing' } })], { repo: [...who, ['branch', 'old']] }),
  scene('trees-create-refused', [
    create({ worktree: { name: 'task', branchName: 'bad..name' } }), create({ worktree: { name: 'task', startRef: 'nowhere' } }), create({ worktree: { name: 'task', branchName: 'main' } }),
    create({ prompt: 'Hello', model: { providerID: 'stub', modelID: 'nope' }, worktree: { name: 'task' } }), create({ directory: '/p/other', worktree: { name: 'task' } }), { path: `/api/git/worktrees?directory=${at}` },
  ]),
  scene('trees-create-fails-in-opencode', [{ opencode: { do: 'answer', match: 'POST /api/session$', status: 500, times: 1 } }, create({ prompt: 'Hello', worktree: { name: 'task' } }), { path: `/api/git/worktrees?directory=${at}` }]),
  scene('trees-create-with-setup', [create({ prompt: 'Hello', worktree: { name: 'task' } }, tree), ...look], { files: { ...files, ...setup({ setupWorktree: ['echo made > made.txt', 'echo ${ROOT_PROJECT_PATH} > from.txt'] }) } }),
  scene('trees-create-with-shared-setup', [create({ prompt: 'Hello', worktree: { name: 'task' } }, tree), ...look], { files: { ...files, ...setup({ setupWorktree: ['echo own > own.txt'] }, { setupWorktree: ['echo shared > shared.txt'] }) } }),
  scene('trees-create-in-a-subfolder', [create({ directory: '/p/project/sub', prompt: 'Hello', worktree: { name: 'task' } }, tree), ...look],
    { settings: { projects: [{ id: `path_${Buffer.from('/p/project/sub').toString('base64url')}`, path: '/p/project/sub', label: 'sub', addedAt: 1700000000000 }] } }),
  scene('trees-create-pull-request', [create({ pullRequest: 42 })]),
  scene('trees-move', [move({ worktree: 'moved' }, tree), ...look, { path: '/api/session/active' }]),
  scene('trees-move-with-changes', [move({ worktree: 'moved', branch: 'feature/moved', carry: ['draft.txt', 'staged.txt'] }, tree), ...look], { repo: dirty }),
  scene('trees-move-refused', [
    move({}), move({ worktree: 'moved', carry: 'draft.txt' }), move({ worktree: 'moved', carry: ['sub/kept.txt', 'none.txt'] }), move({ worktree: 'moved', existingBranch: 'x', branch: 'y' }),
    move({ worktree: 'moved', existingBranch: 'missing' }), move({ worktree: 'moved', startRef: 'nowhere' }), move({ worktree: 'moved', folder: 7 }), { path: `/api/git/worktrees?directory=${at}` },
  ], { repo: dirty }),
  scene('trees-move-fails-in-opencode', [{ opencode: { do: 'answer', match: `/${S}/move`, status: 500, times: 1 } }, move({ worktree: 'moved', carry: ['draft.txt'] }), { path: `/api/git/stashes?directory=${at}` }, { path: `/api/git/status?directory=${at}` }, { path: `/api/git/worktrees?directory=${at}` }], { repo: dirty }),
  scene('trees-move-keeps-the-folder', [move({ worktree: 'moved' }, tree), ...look], { files: { ...files, ...folders([S]) } }),
  scene('trees-move-to-a-folder', [move({ worktree: 'moved', folder: 'New' }, tree), ...look], { files: { ...files, ...folders([S]) } }),
  scene('trees-move-from-plain-folder', [move({ worktree: 'moved' })], { chats: [chat(S, { directory: '/p/other' })] }),
  scene('trees-name', [move({ worktree: 'moved' }, tree), ctl('work.name', { sessionId: S, title: 'Login timeout' }), ctl('work.name', { sessionId: S, title: 'Login timeout', branch: 'fix/login timeout' }), ctl('work.name', { sessionId: S, title: 'Login timeout\nmore', branch: 'fix/login-timeout' }), ctl('work.name', { sessionId: S, title: 'Other', branch: 'fix/other' }), ...look]),
  scene('trees-name-a-placeholder', [
    { path: `/api/git/worktrees?directory=${at}`, body: { mode: 'new', name: 'calm-otter', branchName: 'issue-7-calm-otter', generatedBranchName: 'issue-7-calm-otter', generatedBranchPrefix: 'issue-7-' }, keep: { tree: 'path' } },
    create({ directory: '{{tree}}', prompt: 'Hello' }, { keep: { id: 'sessionId' } }), ctl('work.name', { sessionId: '{{id}}', title: 'Login timeout' }), ctl('work.name', { sessionId: '{{id}}', title: 'Login timeout', branch: 'bad..name' }), ctl('work.name', { sessionId: '{{id}}', title: 'Login timeout', branch: 'main' }),
    ctl('work.name', { sessionId: '{{id}}', title: 'Login timeout', branch: 'fix/login-timeout' }), ctl('work.name', { sessionId: '{{id}}', title: 'Login again', branch: 'fix/again' }), ...look,
  ]),
  scene('trees-follow-a-renamed-chat', [move({ worktree: 'moved', branch: 'feature/a' }, tree), { method: 'PATCH', path: `/api/session/${S}`, body: { title: 'Renamed chat' } }, { opencode: { do: 'emit', type: 'session.renamed', data: { sessionID: S, title: 'Renamed chat' }, directory: '{{tree}}' } }, { sleep: 1500 }, ...look]),
  scene('trees-keep-the-name-of-the-work', [move({ worktree: 'moved', branch: 'feature/a' }, tree), ctl('work.name', { sessionId: S, title: 'Login timeout' }), { method: 'PATCH', path: `/api/session/${S}`, body: { title: 'Renamed chat' } }, { opencode: { do: 'emit', type: 'session.renamed', data: { sessionID: S, title: 'Renamed chat' }, directory: '{{tree}}' } }, { sleep: 1500 }, ...look]),
  scene('trees-keep-a-name-after-a-rename', [move({ worktree: 'moved', branch: 'feature/a' }, tree), ctl('work.name', { sessionId: S, title: 'Login timeout' }), { method: 'PUT', path: '/api/git/worktrees/title?directory={{tree}}', body: { title: 'Mine', by: 'user' } }, { method: 'PATCH', path: `/api/session/${S}`, body: { title: 'Renamed chat' } }, { opencode: { do: 'emit', type: 'session.renamed', data: { sessionID: S, title: 'Renamed chat' }, directory: '{{tree}}' } }, { sleep: 1500 }, ...look]),
  scene('trees-name-after-the-user', [move({ worktree: 'moved', branch: 'feature/a' }, tree), { method: 'PUT', path: '/api/git/worktrees/title?directory={{tree}}', body: { title: 'Mine', by: 'user' } }, ctl('work.name', { sessionId: S, title: 'Agent', branch: 'x' }), ...look]),
  scene('trees-name-a-lead', [ctl('work.name', { sessionId: S, title: 'New name' }), ctl('work.name', { sessionId: S, title: 'New name' })], { chats: [chat(S, { metadata: { openchamber: { lead: { at: 1700000000000 } } } })] }),
  scene('trees-name-a-lead-named-by-the-user', [ctl('work.name', { sessionId: S, title: 'New name' })], { chats: [chat(S, { metadata: { openchamber: { lead: { at: 1700000000000 }, workTitle: { title: 'Scene', by: 'user' } } } })] }),
  scene('trees-folders', [
    move({ worktree: 'moved' }, tree), ctl('folder.move', { directory: '{{tree}}', folder: 'Trees' }), ctl('folder.list', { directory: '{{tree}}' }), ctl('folder.list', { directory: '/p/project' }), ctl('folder.list', { projectId: `path_${Buffer.from('/p/project').toString('base64url')}` }),
    ctl('folder.move', { sessionId: S, folder: null }), ctl('folder.create', { directory: '{{tree}}', name: 'Inside' }), ctl('folder.create', { directory: '/p/other', name: 'There' }), ctl('folder.list', { directory: '/p/other' }),
    ctl('folder.move', { directory: '/p/other', folder: 'There' }), ctl('folder.move', { sessionId: S, directory: '/p/other', folder: 'There' }), ctl('folder.list', {}), ctl('folder.move', { folder: 'x' }),
  ], { files: { ...files, ...folders([]) } }),
];

const pinned = { openchamber: { context_obligatory_messages: [{ id: 'msg_scene_two', createdAt: 1700000000200, role: 'assistant' }, { id: 'msg_scene_one', createdAt: 1700000000100, role: 'user' }, { id: 7 }] } };
const said = [{ id: 'msg_scene_one', type: 'user', text: ' First words ', time: { created: 1700000000100 } }, { id: 'msg_scene_two', type: 'assistant', content: [{ type: 'text', text: 'Reply' }, { type: 'tool', id: 'x' }, { type: 'text', text: ' more ' }], time: { created: 1700000000200 } }];
const keeps = (id: string, where: string, more: Partial<Scene> = {}): Scene => ({
  id, chats: [{ ...chat(S, { directory: where, metadata: pinned }), messages: said } as Control], steps: [
    { opencode: { do: 'compact', id: S } }, { until: { sent: `/${S}/synthetic` } }, { sleep: 300 },
    { opencode: { do: 'compact', id: S } }, { sleep: 400 }, { path: `/api/openchamber/sessions/${S}/metadata` },
  ], ...more,
});
scenes.push(
  keeps('pinned-context', '/p/project'), keeps('pinned-context-elsewhere', '/p/other'),
  scene('trees-create-from-another-machine', [create({ prompt: 'Hello', worktree: { name: 'x' } }, { as: 'hub' }), { path: '/api/openchamber/control', as: 'hub', body: { action: 'session.create', input: { directory: '/p/project', prompt: 'Hello', worktree: 'task', branch: 'feature/hub' } }, ...tree }, ...look]),
  scene('hub-creates-anywhere', ['/p/other', '/p/project/sub', '/p/none', '/p/home', 'rel'].map((directory) => ({ path: '/api/openchamber/control', as: 'hub' as const, body: { action: 'session.create', input: { directory, prompt: 'Hello' } } }))),
);

const far = { sessionId: 'ses_remote01', chosenByAuto: true };
const hub = (action: string, input: Json, more: Partial<Ask> = {}) => ctl(action, input, { as: 'hub', ...more });
const mine = { keep: { id: 'sessionId' } };
scenes.push(
  // The owner of this computer closed it to agents of the other one.
  scene('hub-turned-off-by-the-owner', [hub('models.list', {}), { path: '/api/client-auth/clients', keep: { hubClient: 'clients.0.id' }, aside: true },
    { method: 'PATCH', path: '/api/client-auth/clients/{{hubClient}}', body: { agentsOff: true }, aside: true }, hub('models.list', {}), { path: '/api/openchamber/node/agent-action', body: { action: 'models.list' }, as: 'hub' }, hub('session.create', { directory: '/p/project', prompt: 'Hello' })]),
  scene('hub-acts-like-the-owner', [
    hub('projects.list', {}), hub('session.list', {}), hub('session.list', { directory: '/p/project' }), hub('session.messages', { sessionId: S }), hub('session.send', { sessionId: S, prompt: 'Hi' }), hub('session.status', { sessionId: S }),
    hub('models.search', { directory: '/p/project' }), hub('folder.list', { directory: '/p/project' }), hub('folder.create', { directory: '/p/project', name: 'Hub' }), hub('knowledge.list', { directory: '/p/project' }), hub('session.fork', { sessionId: S, prompt: 'Go' }),
    hub('work.name', { sessionId: S, title: 'x' }), hub('session.archive', { sessionId: S }), hub('session.stop', { sessionId: S }), hub('session.nothing', {}), hub('lead.board', { sessionId: S }), hub('session.compact', { sessionId: S }),
  ]),
  scene('hub-owned-chat', [
    hub('session.create', { directory: '/p/project', title: 'Part', prompt: 'Do a part', remoteOwner: { ...far, authority: 'You decide: all', teamRules: 'Be kind' }, requireSlot: true }, mine),
    hub('session.status', { sessionId: '{{id}}', remoteOwner: far }), hub('session.status', { sessionId: '{{id}}' }), { opencode: { do: 'end', id: 'ses_stub00000001', text: 'Done' } }, { sleep: 1500 },
    hub('session.send', { sessionId: '{{id}}', prompt: 'More', remoteOwner: far }),
    hub('session.send', { sessionId: '{{id}}', prompt: 'Quietly', remoteOwner: { ...far, returnResult: false } }), hub('session.send', { sessionId: '{{id}}', prompt: 'Not mine', remoteOwner: { sessionId: 'ses_other001' } }),
    hub('session.send', { sessionId: '{{id}}', remoteOwner: { ...far, teamRules: 'New', rulesOnly: true } }), hub('session.send', { sessionId: '{{id}}', prompt: 'Loose', remoteOwner: { sessionId: 'ses_other001', returnResult: false } }),
    hub('session.stop', { sessionId: '{{id}}' }), hub('session.stop', { sessionId: '{{id}}', remoteOwner: far }), hub('session.archive', { sessionId: '{{id}}' }), { path: `/api/openchamber/sessions/{{id}}/metadata` },
  ]),
  // The child said it waits, and what it waits for is gone without a word. It is asked about that once.
  ...(['ended', 'nothing'] as const).map((kind) => scene(`hub-child-waits-for-${kind === 'ended' ? 'a-lost-command' : 'nothing'}`, [
    { opencode: { do: 'answer', match: '^GET .*/experimental/job', status: 200, body: { data: [] } } }, { opencode: { do: 'answer', match: '^GET .*/api/shell/', status: 404, body: { _tag: 'ShellNotFoundError', message: 'No such shell' } } },
    hub('session.create', { directory: '/p/project', title: 'Part', prompt: 'Do a part', remoteOwner: far }, mine), { sleep: 500 },
    { method: 'PATCH', path: '/api/session/{{id}}', body: { metadata: { openchamber: { parentID: null, kind: 'operator-child', remoteOwner: { hub: 'parity-hub-server-01', hubLabel: 'parity-hub', sessionId: 'ses_remote01', chosenByAuto: true }, report: { state: 'waiting', summary: 'Started the build', waitingFor: 'the build', minutes: 5, at: 4102444800000, afterIdleId: '', ...(kind === 'ended' && { waitingOn: [{ kind: 'shell', id: 'job_lost', label: 'bun run  build', file: '/tmp/out.log', directory: '/p/project' }] }) } } } } },
    { opencode: { do: 'end', id: 'ses_stub00000001', text: 'Waiting' } }, { sleep: 100000 }, hub('session.status', { sessionId: '{{id}}', remoteOwner: far }),
    { opencode: { do: 'end', id: 'ses_stub00000001', text: 'Nothing came' } }, { sleep: 20000 },
  ])),
  // The user of this computer takes the chat over. The other one hears of it, followed or not.
  ...[true, false].map((follows) => scene(`hub-loses-a-chat${follows ? '' : '-it-asked-once'}`, [
    hub('session.create', { directory: '/p/project', title: 'Part', prompt: 'Do a part', remoteOwner: { ...far, ...(!follows && { ownWork: false }) } }, mine), { sleep: 500 }, { opencode: { do: 'end', id: 'ses_stub00000001', text: 'Done' } }, { sleep: 3000 },
    { method: 'POST', path: '/api/openchamber/sessions/{{id}}/metadata', body: { patch: { openchamber: { remoteOwner: null, kind: null } } } }, { sleep: 20000 }, hub('session.status', { sessionId: '{{id}}', remoteOwner: far }),
  ])),
  scene('hub-loses-a-chat-nobody-follows', [
    { method: 'POST', path: `/api/openchamber/sessions/${S}/metadata`, body: { patch: { openchamber: { remoteOwner: null, kind: null } } } }, { sleep: 2000 },
  ], { chats: [chat(S, { metadata: { openchamber: { kind: 'operator-child', remoteOwner: { hub: 'parity-hub-server-01', hubLabel: 'parity-hub', sessionId: 'ses_remote01', chosenByAuto: true } } } })] }),
  scene('hub-owned-chat-variants', [
    hub('session.create', { directory: '/p/project', prompt: 'a', remoteOwner: { sessionId: 'ses_remote01', ownWork: false } }), hub('session.create', { directory: '/p/project', prompt: 'b', remoteOwner: { sessionId: 'ses_remote01', returnResult: false } }),
    hub('session.create', { directory: '/p/project', remoteOwner: { sessionId: 'ses_remote01' } }), hub('session.create', { directory: '/p/project', prompt: 'c', remoteOwner: 'x' }), hub('session.create', { directory: '/p/project', prompt: 'c', requireSlot: 'yes' }),
    hub('session.create', { directory: '/p/project', prompt: 'c', remoteOwner: {} }), ctl('session.create', { directory: '/p/project', prompt: 'c', remoteOwner: far }), hub('session.fork', { sessionId: S, requireSlot: true }), hub('session.stop', {}), hub('session.archive', {}),
    { opencode: { do: 'answer', match: '/prompt$', status: 500, times: 1 } }, hub('session.create', { directory: '/p/project', prompt: 'fails', remoteOwner: far }),
  ]),
);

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
  scene('trees-create-by-control', [ctl('session.create', { directory: '/p/project', prompt: 'Hello', worktree: 'task-one', branch: 'feature/one', folder: 'Work' }, tree), ...look]),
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
  scene('trees-name-after-the-user', [move({ worktree: 'moved', branch: 'feature/a' }, tree), { method: 'PUT', path: '/api/git/worktrees/title?directory={{tree}}', body: { title: 'Mine', by: 'user' } }, ctl('work.name', { sessionId: S, title: 'Agent', branch: 'x' }), ...look]),
  scene('trees-name-a-lead', [ctl('work.name', { sessionId: S, title: 'New name' }), ctl('work.name', { sessionId: S, title: 'New name' })], { chats: [chat(S, { metadata: { openchamber: { lead: { at: 1700000000000 } } } })] }),
  scene('trees-name-a-lead-named-by-the-user', [ctl('work.name', { sessionId: S, title: 'New name' })], { chats: [chat(S, { metadata: { openchamber: { lead: { at: 1700000000000 }, workTitle: { title: 'Scene', by: 'user' } } } })] }),
  scene('trees-folders', [
    move({ worktree: 'moved' }, tree), ctl('folder.move', { directory: '{{tree}}', folder: 'Trees' }), ctl('folder.list', { directory: '{{tree}}' }), ctl('folder.list', { directory: '/p/project' }), ctl('folder.list', { projectId: `path_${Buffer.from('/p/project').toString('base64url')}` }),
    ctl('folder.move', { sessionId: S, folder: null }), ctl('folder.create', { directory: '{{tree}}', name: 'Inside' }), ctl('folder.create', { directory: '/p/other', name: 'There' }), ctl('folder.list', { directory: '/p/other' }),
    ctl('folder.move', { directory: '/p/other', folder: 'There' }), ctl('folder.move', { sessionId: S, directory: '/p/other', folder: 'There' }), ctl('folder.list', {}), ctl('folder.move', { folder: 'x' }),
  ], { files: { ...files, ...folders([]) } }),
];

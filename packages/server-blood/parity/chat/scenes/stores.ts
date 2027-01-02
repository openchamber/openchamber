import type { Json } from '../../model.ts';
import type { Control } from '../opencode.ts';
import type { Ask, Scene, Step } from '../play.ts';
import { S, S2, S3, chat, del, dir, emit, freshStart, get, list, other, pid, post, quietRestart, raw, send } from './kit.ts';

const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64');
const setFake = (path: string, body: Json): Step => ({ opencode: { do: 'set', path, body } });
const drafts = '/api/session-drafts';
const draftPut = (id: string, text: string, more: Record<string, Json> = {}): Ask =>
  send('PUT', `${drafts}/${id}`, { directory: dir, text, ...more });
const storedDraft = (id: string, more: Record<string, Json> = {}): Json => ({
  id, directory: dir, projectId: null, text: 'Stored', mentions: [], attachments: [],
  createdAt: 1700000000000, updatedAt: 1700000000000, ...more,
});
const draftFile = (items: Json[]): Json => ({ version: 1, drafts: items });
const attachment = (id: string, text: string, more: Record<string, Json> = {}): Json => ({
  id, filename: `${id}.txt`, mimeType: 'text/plain', size: text.length,
  dataUrl: `data:text/plain;base64,${b64(text)}`, ...more,
});
const huge = 'A'.repeat(34_952_536);

const folders = '/api/session-folders';
const folder = (id: string, name: string, more: Record<string, Json> = {}): Json => ({
  id, name, sessionIds: [], createdAt: 1700000000000, ...more,
});
const snap = (more: Record<string, Json> = {}): Json => ({
  version: 1, foldersMap: {}, collapsedFolderIds: [], updatedAt: 1700000000000, ...more,
});
const changes = (...items: Json[]): Ask => send('PATCH', folders, { changes: items });

const todo = (content: string, status = 'pending'): Json => ({ content, status });
const todoTool = (items: Json[]): Json => ({
  type: 'tool', name: 'todowrite', state: { status: 'completed', input: { todos: items } },
});
const assistant = (id: string, content: Json[], created: number, completed?: number): Json => ({
  id, type: 'assistant', content, time: completed === undefined ? { created } : { created, completed },
});
const toolAssistant = (id: string, items: Json[], created = 1700000001000, completed = 1700000001500): Json =>
  assistant(id, [todoTool(items)], created, completed);
const todosPath = (session = S, directory = dir) => `/api/session-todos/${session}?directory=${encodeURIComponent(directory)}`;
const toolSteps = (callId: string, items: Json[], session = S): Step[] => [
  emit('session.tool.input.started', { sessionID: session, id: callId, name: 'todowrite' }),
  emit('session.tool.called', { sessionID: session, id: callId, input: { todos: items } }),
  emit('session.tool.success', { sessionID: session, id: callId, metadata: { todos: items } }),
];

const goalPath = (session = S) => `/api/goals/objective/${session}`;
const goalPut = (body: Json, session = S): Ask => send('PUT', goalPath(session), body);
const goalMeta = (id: string, status: string, objective = 'Ship it'): Json => ({
  openchamber: { goal: { id, status, objective } },
});

const worked: Json = { id: 'msg_scene00000001', type: 'assistant', model: { providerID: 'stub', id: 'alpha' }, content: [{ type: 'text', text: 'I began.' }],
  tokens: { input: 500, output: 20, reasoning: 0, cache: { read: 0, write: 0 } }, finish: 'stop', time: { created: 1700000001000, completed: 1700000002000 } };
const setGoal = (more: Record<string, Json> = {}): Ask => send('POST', `/api/openchamber/sessions/${S}/metadata`,
  { patch: { openchamber: { goal: { id: 'goal-run-1', status: 'active', objective: 'Ship it', createdAt: 1700000000000, updatedAt: 1700000000000, turnsUsed: 0, tokensUsed: 0, ...more } } } });
const goalNow: Ask = get(`/api/openchamber/sessions/${S}/metadata`);
const goalChat = (session: string, id: string, status: string, objective = 'Objective'): Control =>
  chat(session, { metadata: { openchamber: { goal: { id, status, objective } } } });

const draftScenes: Scene[] = [
  { id: 'drafts-basic-list-save-delete', steps: [
    get(drafts), draftPut('d1', 'Hello'), get(drafts), draftPut('d1', 'Updated'),
    get(drafts), del(`${drafts}/d1`), get(drafts), del(`${drafts}/d1`),
  ] },
  { id: 'drafts-text-attachments', steps: [
    draftPut('d1', 'Hello', {
      projectId: pid(dir), lead: true, mentions: ['@file'],
      attachments: [
        { id: 'a1', filename: 'a.txt', mimeType: 'text/plain', size: 5, path: '/p/project/a.txt' },
        { id: 'a2', filename: 'b.bin', mimeType: 'application/octet-stream', size: 5, path: '/p/project/b.bin' },
      ],
      attachmentNotes: [{ id: 'a2', reason: 'too-large', size: 5, filename: 'b.bin' }],
    }),
    get(drafts),
    get(`${drafts}/d1/attachments/a1`),
    draftPut('d1', 'Updated', {
      attachments: [
        { id: 'a1', filename: 'a.txt', mimeType: 'text/plain', size: 5 },
        { id: 'a3', filename: 'ghost.txt', mimeType: 'text/plain', size: 0 },
      ],
      removedAttachmentNotes: ['a2'],
    }),
    get(drafts),
    get(`${drafts}/d1/attachments/a1`),
    del(`${drafts}/d1`),
    get(drafts),
  ] },
  { id: 'drafts-preloaded-attachment', quiet: quietRestart, files: {
    ...freshStart,
    'data/session-drafts.json': draftFile([
      storedDraft('d1', { attachments: [
        { kind: 'data', id: 'a1', filename: 'a.txt', mimeType: 'text/plain', size: 5, stamp: 'fixed' },
      ] }),
      storedDraft('d2', { attachments: [
        { kind: 'data', id: 'a2', filename: 'b.txt', mimeType: 'text/plain', size: 5, pending: true },
      ] }),
    ]),
    'data/session-drafts/d1/a1': 'hello',
  }, steps: [
    get(drafts),
    get(`${drafts}/d1/attachments/a1`),
    get(`${drafts}/d2/attachments/a2`),
    { restart: 'stop' }, { sleep: 1200 },
    get(`${drafts}/d1/attachments/a1`),
    { restart: 'kill' }, { sleep: 1200 },
    get(drafts),
    get(`${drafts}/d1/attachments/a1`),
    del(`${drafts}/d1`),
    get(`${drafts}/d1/attachments/a1`),
  ] },
  { id: 'drafts-validation-body', steps: [
    draftPut('_bad', 'x'),
    send('PUT', `${drafts}/d1`, {}),
    send('PUT', `${drafts}/d1`, { directory: dir, text: 7 }),
    send('PUT', `${drafts}/d1`, { directory: dir, text: 'x', mentions: 'x' }),
    send('PUT', `${drafts}/d1`, { directory: dir, text: 'x', mentions: list(501, () => 'a') }),
    send('PUT', `${drafts}/d1`, { directory: dir, text: 'x'.repeat(200001) }),
    send('PUT', `${drafts}/d1`, { directory: dir, text: 'x', attachments: list(21, (i) => ({ id: `a${i}`, filename: 'a', mimeType: 'text/plain', size: 0 })) }),
    send('PUT', `${drafts}/d1`, { directory: dir, text: 'x', lead: false }),
    send('PUT', `${drafts}/d1`, { directory: dir, text: 'x', targetFolderId: '' }),
    send('PUT', `${drafts}/d1`, { directory: dir, text: 'x', attachmentNotes: [{ id: 'a1', reason: 'machine-bound', size: 1 }] }),
    send('PUT', `${drafts}/d1`, { directory: dir, text: 'x', projectId: 5 }),
    get(drafts),
  ] },
  { id: 'drafts-validation-attachments', steps: [
    send('PUT', `${drafts}/d1`, { directory: dir, text: 'x', attachments: [{
      id: 'a1', filename: 'a', mimeType: 'text/plain', size: 1, dataUrl: 'data:text/plain,notbase64',
    }] }),
    send('PUT', `${drafts}/d1`, { directory: dir, text: 'x', attachments: [attachment('_bad', 'hello')] }),
    send('PUT', `${drafts}/d1`, { directory: dir, text: 'x', attachments: [{
      id: 'a1', filename: 'a'.repeat(1025), mimeType: 'text/plain', size: 1,
    }] }),
    send('PUT', `${drafts}/d1`, { directory: dir, text: 'x', attachments: [{
      id: 'a1', filename: 'a', mimeType: 'm'.repeat(257), size: 1,
    }] }),
    send('PUT', `${drafts}/d1`, { directory: dir, text: 'x', attachments: [{
      id: 'a1', filename: 'a', mimeType: 'text/plain', size: -1,
    }] }),
    send('PUT', `${drafts}/d1`, { directory: dir, text: 'x', attachments: [{
      id: 'a1', filename: 'a', mimeType: 'text/plain', size: 1, path: '',
    }] }),
    send('PUT', `${drafts}/d1`, { directory: dir, text: 'x', removedAttachmentNotes: 'a' }),
    get(drafts),
  ] },
  { id: 'drafts-raw-and-type', steps: [
    raw('PUT', `${drafts}/d1`, '{'),
    raw('PUT', `${drafts}/d1`, '{"directory":"/p/project","text":"x"}', 'text/plain'),
    raw('PUT', `${drafts}/d1`, '[]'),
    raw('PUT', `${drafts}/d1`, 'null'),
    send('PUT', `${drafts}/d1`),
    del(`${drafts}/_bad`),
    get(`${drafts}/_bad/attachments/a1`),
    get(`${drafts}/d1/attachments/_bad`),
    get(`${drafts}/unknown/attachments/unknown`),
    get(`${drafts}/d1/attachments/unknown`),
  ] },
  { id: 'drafts-limits', files: { 'data/session-drafts.json': draftFile(list(200, (i) => storedDraft(`d${String(i).padStart(3, '0')}`))) }, steps: [
    draftPut('new-one', 'New'),
    draftPut('new-one', 'New again'),
    draftPut('d000', 'Updated'),
    del(`${drafts}/d000`),
    draftPut('new-one', 'New'),
    del(`${drafts}/new-one`),
  ] },
  { id: 'drafts-attachment-too-large', steps: [
    draftPut('d1', 'Keep'),
    draftPut('d1', 'Big', { attachments: [attachment('a1', 'x', { dataUrl: `data:text/plain;base64,${huge}` })] }),
    get(drafts),
    get(`${drafts}/d1/attachments/a1`),
    del(`${drafts}/d1`),
    get(drafts),
  ] },
  { id: 'drafts-bad-store', files: { 'data/session-drafts.json': '{' }, steps: [
    get(drafts), draftPut('d1', 'x'), del(`${drafts}/d1`), get(`${drafts}/d1/attachments/a1`),
    { file: 'session-drafts.json', text: '{"version":0,"drafts":[]}' },
    get(drafts), draftPut('d1', 'x'), del(`${drafts}/d1`),
  ] },
  { id: 'drafts-restart', quiet: quietRestart, files: { ...freshStart }, steps: [
    draftPut('d1', 'Before stop', { attachments: [
      { id: 'a1', filename: 'a.txt', mimeType: 'text/plain', size: 5, path: '/p/project/a.txt' },
    ] }),
    get(drafts),
    { restart: 'stop' }, { sleep: 1200 },
    get(drafts),
    get(`${drafts}/d1/attachments/a1`),
    { restart: 'kill' }, { sleep: 1200 },
    get(drafts),
    del(`${drafts}/d1`),
    get(drafts),
  ] },
  { id: 'drafts-concurrent', steps: [
    get(drafts),
    { together: [draftPut('c1', 'One'), del(`${drafts}/missing`)] },
    get(drafts),
    { together: [draftPut('c1', 'Two'), draftPut('c1', 'Two')] },
    get(drafts),
    del(`${drafts}/c1`),
    get(drafts),
  ] },
  { id: 'drafts-old-write-after-new', steps: [
    draftPut('d1', 'New', { attachments: [
      { id: 'a1', filename: 'a.txt', mimeType: 'text/plain', size: 5, path: '/p/project/a.txt' },
    ] }),
    get(drafts),
    draftPut('d1', 'Old', { updatedAt: 1, attachments: [
      { id: 'a1', filename: 'a.txt', mimeType: 'text/plain', size: 5, path: '/p/project/a.txt' },
    ] }),
    get(drafts),
    get(`${drafts}/d1/attachments/a1`),
    del(`${drafts}/d1`),
  ] },
  { id: 'drafts-roles', steps: [
    send('PUT', `${drafts}/d1`, { directory: dir, text: 'None' }, { as: 'none' }),
    send('PUT', `${drafts}/d1`, { directory: dir, text: 'No origin' }, { as: 'no origin' }),
    send('PUT', `${drafts}/d1`, { directory: dir, text: 'Foreign' }, { as: 'foreign origin' }),
    get(drafts, { as: 'none' }),
    get(drafts, { as: 'foreign origin' }),
    get(drafts),
    { stream: 'drafts-device', path: drafts, as: 'device' },
    { stream: 'drafts-hub', path: drafts, as: 'hub' },
  ] },
  { id: 'drafts-target-folder-resolution', files: {
    'data/sessions-directories.json': snap({ foldersMap: { [dir]: [folder('f1', 'One', { mergedFolderIds: ['f2'] })] } }),
  }, steps: [
    get(drafts),
    draftPut('d1', 'Targeted', { projectId: pid(dir), targetFolderId: 'f2' }),
    get(drafts),
    draftPut('d2', 'Plain'),
    get(drafts),
  ] },
];

const folderScenes: Scene[] = [
  { id: 'folders-basic', steps: [
    get(folders),
    changes({ type: 'create', scopeKey: dir, folder: { id: 'f1', name: 'One', parentId: null, createdAt: 1700000000000 } }),
    get(folders),
    changes({ type: 'rename', scopeKey: dir, folderId: 'f1', name: 'Renamed' }),
    get(folders),
    changes({ type: 'assign', scopeKey: dir, folderId: 'f1', sessionIds: ['s1', 's2'] }),
    get(folders),
    changes({ type: 'unassign', scopeKey: dir, sessionIds: ['s1'] }),
    get(folders),
    changes({ type: 'delete', scopeKey: dir, folderIds: ['f1'] }),
    get(folders),
  ] },
  { id: 'folders-post-whole-copy', steps: [
    get(folders),
    post(folders, snap({ foldersMap: { [dir]: [folder('f1', 'One', { sessionIds: ['s1'] })] } })),
    get(folders),
    post(folders, snap({ foldersMap: { [dir]: [folder('f1', 'One', { sessionIds: ['s1'] })] } })),
    get(folders),
    post(folders, snap({ foldersMap: { [dir]: [folder('f2', 'ONE', { sessionIds: ['s2'] })] } })),
    get(folders),
    post(folders, snap({ foldersMap: { [dir]: [folder('f3', 'Three')] }, collapsedFolderIds: ['f3'] })),
    get(folders),
  ] },
  { id: 'folders-patch-tree-ops', steps: [
    changes(
      { type: 'create', scopeKey: dir, folder: { id: 'f1', name: 'Root', parentId: null, createdAt: 1700000000000 } },
      { type: 'create', scopeKey: dir, folder: { id: 'f2', name: 'Child', parentId: 'f1', createdAt: 1700000000000 } },
      { type: 'create', scopeKey: dir, folder: { id: 'f3', name: 'Orphan', parentId: 'missing', createdAt: 1700000000000 } },
    ),
    get(folders),
    changes(
      { type: 'create', scopeKey: dir, folder: { id: 'f1', name: 'Duplicate', parentId: null, createdAt: 1700000000000 } },
      { type: 'rename', scopeKey: dir, folderId: 'f1', name: 'Renamed' },
      { type: 'rename', scopeKey: dir, folderId: 'missing', name: 'None' },
    ),
    get(folders),
    changes({ type: 'assign', scopeKey: dir, folderId: 'f2', sessionIds: ['s1', 's2'] }),
    changes({ type: 'assign', scopeKey: dir, folderId: 'f2', sessionIds: ['s1'] }),
    get(folders),
    changes({ type: 'assign', scopeKey: dir, folderId: 'f3', sessionIds: ['s1'], from: { s1: 'f2' } }),
    get(folders),
    changes({ type: 'unassign', scopeKey: dir, sessionIds: ['s1'], from: { s1: 'f2' } }),
    get(folders),
    changes({ type: 'delete', scopeKey: dir, folderIds: ['f1'] }),
    get(folders),
    changes({ type: 'create', scopeKey: dir, folder: { id: 'f1', name: 'Again', parentId: null, createdAt: 1700000000000 } }),
    get(folders),
  ] },
  { id: 'folders-patch-forget-import', steps: [
    changes(
      { type: 'create', scopeKey: dir, folder: { id: 'f1', name: 'One', parentId: null, createdAt: 1700000000000 } },
      { type: 'create', scopeKey: dir, folder: { id: 'f2', name: 'Two', parentId: 'f1', createdAt: 1700000000000 } },
      { type: 'assign', scopeKey: dir, folderId: 'f1', sessionIds: ['s1', 's2'] },
      { type: 'assign', scopeKey: dir, folderId: 'f2', sessionIds: ['s3'] },
    ),
    get(folders),
    changes({ type: 'forget-sessions', sessionIds: ['s1'] }),
    get(folders),
    changes({ type: 'forget-scopes', scopeKeys: [dir] }),
    get(folders),
    changes({
      type: 'import',
      foldersMap: { [dir]: [folder('f1', 'Revived'), folder('n1', 'New', { sessionIds: ['s9'] })] },
      deletedFolderIds: { oldfolder: 1 },
    }),
    get(folders),
    changes({ type: 'import', foldersMap: { [dir]: [folder('n2', 'NEW', { sessionIds: ['s10'] })] } }),
    get(folders),
  ] },
  { id: 'folders-validation-post', steps: [
    post(folders, []),
    post(folders, {}),
    post(folders, { version: 2, foldersMap: {}, collapsedFolderIds: [], updatedAt: 1 }),
    post(folders, snap({ foldersMap: { [dir]: [{ id: 'f1', name: 'x' }] } })),
    post(folders, snap({ foldersMap: [] })),
    post(folders, snap({ collapsedFolderIds: 'x' })),
    post(folders, snap({ deletedFolderIds: { f1: 'x' } })),
    post(folders, snap({ folderOrder: { [dir]: 'x' } })),
    post(folders, snap({ removedMemberIds: { [dir]: { s1: 'x' } } })),
    post(folders, snap({ updatedAt: 0 })),
    post(folders, snap({ updatedAt: 'x' })),
    post(folders, snap({ foldersMap: { [dir]: [folder('f1', 'x'.repeat(4 * 1024 * 1024))] } })),
    get(folders),
  ] },
  { id: 'folders-validation-patch', steps: [
    send('PATCH', folders, {}),
    send('PATCH', folders, { changes: [] }),
    send('PATCH', folders, { changes: 'x' }),
    changes({ type: 'create', scopeKey: ' ', folder: { id: 'f1', name: 'x', parentId: null, createdAt: 1 } }),
    changes({ type: 'create', scopeKey: dir, folder: { id: 'f1', name: ' ', parentId: null, createdAt: 1 } }),
    changes({ type: 'rename', scopeKey: dir, folderId: 'f1', name: ' ' }),
    changes({ type: 'delete', scopeKey: dir, folderIds: [] }),
    changes({ type: 'assign', scopeKey: dir, folderId: 'f1', sessionIds: [] }),
    changes({ type: 'unassign', scopeKey: dir, sessionIds: [] }),
    changes({ type: 'assign', scopeKey: dir, folderId: 'f1', sessionIds: ['s1'], from: { s1: 7 } }),
    changes({ type: 'import', foldersMap: { [dir]: [{ id: 'f1' }] } }),
    changes({ type: 'import', foldersMap: { [dir]: [folder('big', 'y'.repeat(4 * 1024 * 1024))] } }),
    send('PATCH', folders, { changes: list(1001, () => ({ type: 'forget-sessions', sessionIds: ['s1'] })) }),
    get(folders),
  ] },
  { id: 'folders-raw-and-type', steps: [
    raw('PATCH', folders, '{'),
    raw('POST', folders, '{'),
    raw('PATCH', folders, '{"changes":[{"type":"forget-sessions","sessionIds":["s1"]}]}', 'text/plain'),
    raw('POST', folders, JSON.stringify(snap()), 'text/plain'),
    raw('POST', folders, 'null'),
    raw('POST', folders, '"x"'),
    get(folders),
  ] },
  { id: 'folders-bad-store', files: { 'data/sessions-directories.json': '{' }, steps: [
    get(folders),
    changes({ type: 'forget-sessions', sessionIds: ['s1'] }),
    post(folders, snap({ foldersMap: { [dir]: [folder('f1', 'One')] } })),
    get(folders),
    { file: 'sessions-directories.json', text: '{"version":1,"foldersMap":{},"collapsedFolderIds":[],"updatedAt":0}' },
    get(folders),
    changes({ type: 'create', scopeKey: dir, folder: { id: 'f2', name: 'Two', parentId: null, createdAt: 1 } }),
    get(folders),
  ] },
  { id: 'folders-restart', quiet: quietRestart, files: { ...freshStart }, steps: [
    changes({ type: 'create', scopeKey: dir, folder: { id: 'f1', name: 'One', parentId: null, createdAt: 1700000000000 } }),
    get(folders),
    { restart: 'stop' }, { sleep: 1200 },
    get(folders),
    changes({ type: 'rename', scopeKey: dir, folderId: 'f1', name: 'Stopped' }),
    { restart: 'kill' }, { sleep: 1200 },
    get(folders),
  ] },
  { id: 'folders-concurrent', steps: [
    get(folders),
    { together: [post(folders, snap({ foldersMap: { [dir]: [folder('f1', 'One')] } })), post(folders, snap({ foldersMap: { [dir]: [folder('f1', 'One')] } }))] },
    get(folders),
    changes({ type: 'delete', scopeKey: dir, folderIds: ['missing'] }),
    { together: [get(folders), get(folders)] },
    get(folders),
  ] },
  { id: 'folders-roles', steps: [
    get(folders, { as: 'none' }),
    get(folders, { as: 'no origin' }),
    get(folders, { as: 'foreign origin' }),
    changes({ type: 'create', scopeKey: dir, folder: { id: 'f1', name: 'One', parentId: null, createdAt: 1 } }),
    send('PATCH', folders, { changes: [{ type: 'create', scopeKey: dir, folder: { id: 'f2', name: 'Two', parentId: null, createdAt: 1 } }] }, { as: 'foreign origin' }),
    send('PATCH', folders, { changes: [{ type: 'rename', scopeKey: dir, folderId: 'f1', name: 'By no origin' }] }, { as: 'no origin' }),
    get(folders),
    { stream: 'folders-device', path: folders, as: 'device' },
    { stream: 'folders-hub', path: folders, as: 'hub' },
  ] },
  { id: 'folders-events-redirect', steps: [
    get(folders),
    changes({ type: 'import', foldersMap: { [dir]: [folder('a', 'A', { mergedFolderIds: ['z'] })] } }),
    get(folders),
    changes({ type: 'delete', scopeKey: dir, folderIds: ['a'] }),
    get(folders),
  ] },
];

const todoScenes: Scene[] = [
  { id: 'todos-history-read', chats: [chat(S, {}, [
    toolAssistant('m1', [todo('One'), todo('Two', 'in_progress')]),
    assistant('m2', [{ type: 'text', text: 'No tools' }], 1700000002000, 1700000002500),
  ])], steps: [
    setFake('/api/config', [{ type: 'document', path: '/p/project/opencode.json', info: { experimental: { todo: true } } }]),
    get(todosPath()), get(todosPath()), { sleep: 1100 }, get(todosPath()), { look: 'data/session-todos.json' },
  ] },
  { id: 'todos-event-list-and-updates', chats: [chat(S)], steps: [
    ...toolSteps('call-1', [todo('A'), todo('B', 'in_progress')]),
    { sleep: 1100 }, get(todosPath()), get(todosPath()),
    ...toolSteps('call-2', [{ content: '', status: 'completed' }, todo('C', 'weird'), todo('D', 'completed'), todo('E', 'cancelled'), todo('F', 'in_progress')]),
    { sleep: 1100 }, get(todosPath()),
    emit('session.tool.input.started', { sessionID: S, id: 'call-3', name: 'todowrite' }),
    emit('session.tool.failed', { sessionID: S, id: 'call-3' }),
    emit('session.tool.success', { sessionID: S, id: 'call-3', metadata: { todos: [todo('Ignored')] } }),
    get(todosPath()),
    emit('session.revert.staged', { sessionID: S }),
    { sleep: 1100 }, get(todosPath()),
    emit('session.deleted', { sessionID: S }),
    { sleep: 1100 }, get(todosPath()),
    { sleep: 1100 }, get(todosPath()), { look: 'data/session-todos.json' },
  ] },
  { id: 'todos-history-pages', chats: [chat(S, {}, [
    toolAssistant('m1', [todo('Deep in history')], 1700000001000, 1700000001500),
    ...list(50, (i) => assistant(`m${i + 2}`, [{ type: 'text', text: `Reply ${i}` }], 1700000002000 + i * 1000, 1700000002500 + i * 1000)),
  ])], steps: [
    setFake('/api/config', [{ type: 'document', path: '/p/project/opencode.json', info: { experimental: { todo: true } } }]),
    get(todosPath()), get(todosPath()), { sleep: 1100 }, get(todosPath()), { look: 'data/session-todos.json' },
  ] },
  { id: 'todos-history-revert', chats: [chat(S, { revert: { messageID: 'm2' } }, [
    toolAssistant('m1', [todo('Visible')], 1700000001000, 1700000001500),
    toolAssistant('m2', [todo('Reverted')], 1700000002000, 1700000002500),
  ])], steps: [
    setFake('/api/config', [{ type: 'document', path: '/p/project/opencode.json', info: { experimental: { todo: true } } }]),
    get(todosPath()), get(todosPath()), { sleep: 1100 }, get(todosPath()),
  ] },
  { id: 'todos-off-and-dev-version', chats: [chat(S, {}, [toolAssistant('m1', [todo('From history')])])], steps: [
    get(todosPath()), get(todosPath()),
    emit('config.updated', {}),
    get(todosPath()),
    setFake('/api/info', { version: '0.0.0-dev-1' }),
    emit('config.updated', {}),
    get(todosPath()), get(todosPath()), get(todosPath()),
  ] },
  { id: 'todos-flags-config', chats: [chat(S, {}, [toolAssistant('m1', [todo('From history')])])], steps: [
    setFake('/api/config', [{ type: 'document', path: '/p/project/opencode.json', info: { experimental: { all_flags: true } } }]),
    get(todosPath()), get(todosPath()),
    setFake('/api/config', [{ type: 'document', path: '/p/project/opencode.json', info: { experimental: { todo: false, all_flags: true } } }]),
    emit('config.updated', { directory: dir }),
    get(todosPath()), get(todosPath()),
  ] },
  { id: 'todos-local-build', chats: [chat(S, {}, [toolAssistant('m1', [todo('Local')])])], steps: [
    setFake('/api/info', { version: 'local' }),
    get(todosPath()), get(todosPath()), { sleep: 1100 }, get(todosPath()),
  ] },
  { id: 'todos-validation-errors', chats: [chat(S)], steps: [
    get(`/api/session-todos/abc?directory=${encodeURIComponent(dir)}`),
    get(`/api/session-todos/ses_bad!?directory=${encodeURIComponent(dir)}`),
    get(`/api/session-todos/${S}`),
    get(`/api/session-todos/${S}?directory=%20`),
    get(`/api/session-todos/${S}?directory=`),
    setFake('/api/config', [{ type: 'document', path: '/p/project/opencode.json', info: { experimental: { todo: true } } }]),
    get(`/api/session-todos/unknown_session?directory=${encodeURIComponent(dir)}`),
    get(`/api/session-todos/ses_space01?directory=${encodeURIComponent('/spaces/demo')}`),
    get(todosPath(S, other)), get(todosPath(S, dir)),
  ] },
  { id: 'todos-limits', chats: [chat(S, {}, [assistant('m1', [todoTool([
    todo('', 'pending'), { content: 5, status: 'pending' },
    ...list(205, (i) => todo(i === 0 ? 'x'.repeat(2010) : `Task ${i}`, i === 1 ? 'nonsense' : 'completed')),
  ])], 1700000001000, 1700000001500)])], steps: [
    setFake('/api/config', [{ type: 'document', path: '/p/project/opencode.json', info: { experimental: { todo: true } } }]),
    get(todosPath()), get(todosPath()), { sleep: 1100 }, get(todosPath()), { look: 'data/session-todos.json' },
  ] },
  { id: 'todos-restart', quiet: quietRestart, files: { ...freshStart }, chats: [chat(S, {}, [toolAssistant('m1', [todo('Persisted')])])], steps: [
    setFake('/api/config', [{ type: 'document', path: '/p/project/opencode.json', info: { experimental: { todo: true } } }]),
    get(todosPath()), { sleep: 1100 }, get(todosPath()),
    { restart: 'stop' }, { sleep: 1200 }, get(todosPath()),
    { restart: 'kill' }, { sleep: 1200 }, get(todosPath()),
  ] },
  { id: 'todos-bad-file', files: { 'data/session-todos.json': '{' }, chats: [chat(S, {}, [toolAssistant('m1', [todo('Recovered')])])], steps: [
    setFake('/api/config', [{ type: 'document', path: '/p/project/opencode.json', info: { experimental: { todo: true } } }]),
    get(todosPath()), get(todosPath()), { sleep: 1100 }, get(todosPath()), { look: 'data/session-todos.json' },
  ] },
  { id: 'todos-old-format-file', files: {
    'data/session-todos.json': { version: 0, sessions: { [S]: { directory: dir, todos: [todo('Old')], checkedThrough: null, updatedAt: 1 } } },
  }, chats: [chat(S, {}, [toolAssistant('m1', [todo('History')])])], steps: [
    setFake('/api/config', [{ type: 'document', path: '/p/project/opencode.json', info: { experimental: { todo: true } } }]),
    get(todosPath()), get(todosPath()), { sleep: 1100 }, get(todosPath()), { look: 'data/session-todos.json' },
  ] },
  { id: 'todos-concurrent', chats: [chat(S, {}, [toolAssistant('m1', [todo('Together')])])], steps: [
    setFake('/api/config', [{ type: 'document', path: '/p/project/opencode.json', info: { experimental: { todo: true } } }]),
    get(todosPath()),
    { together: [get(todosPath()), get(todosPath())] },
    get(todosPath()), get(todosPath()),
  ] },
  { id: 'todos-roles', chats: [chat(S, {}, [toolAssistant('m1', [todo('Role')])])], steps: [
    setFake('/api/config', [{ type: 'document', path: '/p/project/opencode.json', info: { experimental: { todo: true } } }]),
    get(todosPath(), { as: 'none' }),
    get(todosPath(), { as: 'no origin' }),
    get(todosPath(), { as: 'foreign origin' }),
    get(todosPath()),
    { stream: 'todos-device', path: todosPath(), as: 'device' },
    { stream: 'todos-hub', path: todosPath(), as: 'hub' },
  ] },
];

const goalScenes: Scene[] = [
  { id: 'goals-put-get-delete', steps: [
    get(goalPath()),
    goalPut({ content: 'Ship parity' }),
    get(goalPath()),
    goalPut({ content: 'Changed' }),
    del(goalPath()),
    get(goalPath()),
    del(goalPath()),
  ] },
  { id: 'goals-validation', steps: [
    goalPut({ content: 'x' }, 'abc'),
    goalPut({ content: 'x' }, 'bad!'),
    goalPut({}),
    goalPut({ content: '   ' }),
    goalPut({ content: null }),
    raw('PUT', goalPath(), '[]'),
    goalPut({ content: 42 }), get(goalPath()),
    goalPut({ content: { a: 1 } }), get(goalPath()),
    goalPut({ content: false }), get(goalPath()),
  ] },
  { id: 'goals-truncate-raw', steps: [
    goalPut({ content: `  ${'x'.repeat(5100)}  ` }),
    get(goalPath()),
    { look: 'data/goals/ses_scene0001.md' },
    raw('PUT', goalPath(), '{'),
    raw('PUT', goalPath(), '{"content":"ok"}', 'text/plain'),
    raw('PUT', goalPath(), '{"content":"Late"}', 'application/json; charset=utf-8'),
    get(goalPath()),
  ] },
  { id: 'goals-goal-id-conflict', chats: [
    goalChat(S, 'g1', 'active'), goalChat(S2, 'g2', 'complete'), chat(S3),
  ], steps: [
    goalPut({ content: 'New', goalId: 'g1' }),
    goalPut({ content: 'New', goalId: 'g2' }),
    goalPut({ content: 'No id' }),
    goalPut({ goalId: 'g1' }),
    goalPut({ content: 'x', goalId: 'g2' }, S2),
    goalPut({ content: 'x' }, S2),
    goalPut({ content: 'x', goalId: 'g1' }, S3),
    goalPut({ content: 'x', goalId: 'g1' }, 'ses_unknown01'),
    get(goalPath(S2)),
  ] },
  { id: 'goals-restart', quiet: quietRestart, files: { ...freshStart }, steps: [
    goalPut({ content: 'Survives' }),
    get(goalPath()),
    { restart: 'stop' }, { sleep: 1200 }, get(goalPath()),
    { restart: 'kill' }, { sleep: 1200 }, get(goalPath()),
    del(goalPath()), get(goalPath()),
  ] },
  { id: 'goals-old-file', files: { 'data/goals/ses_scene0001.md': `  ${'z'.repeat(5200)}` }, steps: [
    get(goalPath()), get(goalPath()),
    goalPut({ content: 'Small' }),
    get(goalPath()), del(goalPath()), get(goalPath()),
  ] },
  ...[dir, '/p/other'].map((folder): Scene => ({ id: folder === dir ? 'goals-run-and-stop' : 'goals-run-elsewhere', chats: [chat(S, { directory: folder }, [worked])], steps: [
    setGoal(), { sleep: 4200 }, goalNow,
    { opencode: { do: 'end', id: S, outcome: 'interrupted', reason: 'user' } }, { sleep: 4200 }, goalNow,
    setGoal({ status: 'active', statusReason: 'resumed' }), { sleep: 1500 }, goalNow,
    { opencode: { do: 'end', id: S, text: 'One part is done.' } }, { sleep: 7000 }, goalNow,
  ] })),
  { id: 'goals-budget-runs-out', chats: [chat(S, {}, [worked])], steps: [setGoal({ tokenBudget: 100 }), { sleep: 4200 }, goalNow] },
  { id: 'goals-pause-and-archive', chats: [chat(S, {}, [worked])], steps: [
    setGoal(), { sleep: 1000 }, setGoal({ status: 'paused' }), { sleep: 4200 }, goalNow,
    setGoal({ status: 'active' }), { sleep: 1000 }, send('POST', '/api/openchamber/sessions/archive', { ids: [S] }), { sleep: 4200 }, goalNow,
  ] },
  { id: 'goals-concurrent', steps: [
    goalPut({ content: 'Start' }), get(goalPath()),
    { together: [goalPut({ content: 'Together' }), goalPut({ content: 'Together' })] },
    get(goalPath()),
    del(goalPath()), get(goalPath()),
  ] },
  { id: 'goals-roles', files: { 'data/goals/ses_scene0001.md': 'Goal text' }, steps: [
    get(goalPath(), { as: 'none' }),
    get(goalPath(), { as: 'no origin' }),
    get(goalPath(), { as: 'foreign origin' }),
    send('PUT', goalPath(), { content: 'Foreign' }, { as: 'foreign origin' }),
    send('PUT', goalPath(), { content: 'No origin' }, { as: 'no origin' }),
    get(goalPath()),
    { stream: 'goals-device', path: goalPath(), as: 'device' },
    { stream: 'goals-hub', path: goalPath(), as: 'hub' },
  ] },
];

export const scenes: Scene[] = [
  ...draftScenes, ...folderScenes, ...todoScenes, ...goalScenes,
];

import type { Json } from '../../model.ts';
import type { Control } from '../opencode.ts';
import type { Ask, Scene, Step } from '../play.ts';

const S = 'ses_scene0001';
const S2 = 'ses_scene0002';
const S3 = 'ses_scene0003';
const S4 = 'ses_scene0004';
const S5 = 'ses_scene0005';
const S6 = 'ses_scene0006';
const S7 = 'ses_scene0007';
const S8 = 'ses_scene0008';
const dir = '/p/project';
const other = '/p/other';
const recent = Date.now() - 60_000;
const pid = (place: string) => `path_${Buffer.from(place, 'utf8').toString('base64url')}`;
const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64');
const get = (path: string, more: Partial<Ask> = {}): Ask => ({ path, ...more });
const send = (method: string, path: string, body?: Json, more: Partial<Ask> = {}): Ask => ({
  method, path, ...(body === undefined ? {} : { body }), ...more,
});
const post = (path: string, body?: Json, more: Partial<Ask> = {}): Ask => send('POST', path, body, more);
const del = (path: string, more: Partial<Ask> = {}): Ask => send('DELETE', path, undefined, more);
const raw = (method: string, path: string, text: string, type = 'application/json'): Ask => send(method, path, undefined, { raw: text, type });
const chat = (id = S, more: Record<string, Json> = {}, messages?: Json[]): Control => ({
  do: 'chat',
  chat: { id, title: 'Scene', directory: dir, agent: 'build', model: { providerID: 'stub', id: 'alpha' },
    time: { created: 1700000000000, updated: 1700000000000 }, ...more },
  ...(messages ? { messages } : {}),
});
const setFake = (path: string, body: Json): Step => ({ opencode: { do: 'set', path, body } });
const emit = (type: string, data: Json, directory = dir): Step => ({ opencode: { do: 'emit', type, data, directory } });
const list = (length: number, make: (index: number) => Json): Json[] => Array.from({ length }, (_value, index) => make(index));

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
const freshStart = { 'data/managed-opencode/web': 'blocked' };
const quietRestart = ['^(ready|openchamber:session-statuses-ready)$'];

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
  id, type: 'assistant', content, time: { created, ...(completed === undefined ? {} : { completed }) },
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

const syncPath = '/api/session-knowledge/sync';
const pinPath = '/api/session-knowledge/pin';
const summaryPath = (query = ''): string => `/api/session-knowledge/summary${query}`;
const sync = (body: Json): Ask => post(syncPath, body);
const pin = (body: Json): Ask => post(pinPath, body);
const ctxDir = `projects/${pid(dir)}`;
const ctxFile = (notes: Json[], plans: Json[], more: Record<string, Json> = {}): Json => ({
  version: 2, notes, todos: [], plans, planSessions: {}, ...more,
});
const note = (id: string, body: string): Json => ({
  id, body, createdAt: 1700000000000, updatedAt: 1700000000000, source: 'manual', pinned: false,
});
const planItem = (id: string, title: string): Json => ({ id, file: `${id}.md`, title, createdAt: 1700000000000, pinned: false });

const childrenPath = '/api/openchamber/session-index/children';

const searchPath = (q: string, more = ''): string =>
  `/api/openchamber/message-search?q=${encodeURIComponent(q)}${more ? `&${more}` : ''}`;
const sessionsPath = (query: string): string => `/api/openchamber/message-search/sessions?${query}`;
const goalChat = (session: string, id: string, status: string, objective = 'Objective'): Control =>
  chat(session, { metadata: { openchamber: { goal: { id, status, objective } } } });
const userMsg = (id: string, text: string, created: number): Json => ({ id, type: 'user', text, time: { created } });
const assistantMsg = (id: string, text: string, created: number, completed: number): Json => ({
  id, type: 'assistant', content: [{ type: 'text', text }], time: { created, completed },
});
const searchChats: Control[] = [
  chat(S, { title: 'Alpha notes', time: { created: 1700000000000, updated: 1700000006000 } }, [
    userMsg('m1', 'alpha beta gamma', 1700000001000),
    assistantMsg('m2', 'alpha delta reply', 1700000002000, 1700000003000),
    userMsg('m3', 'beta only here', 1700000004000),
    assistantMsg('m4', 'alpha second answer', 1700000005000, 1700000006000),
  ]),
  chat(S2, { title: 'Other notes', directory: other, time: { created: 1700000100000, updated: 1700000103000 } }, [
    userMsg('m5', 'alpha other place', 1700000101000),
    assistantMsg('m6', 'omega reply', 1700000102000, 1700000103000),
  ]),
  chat(S3, { title: 'Archived notes', time: { created: 1700000200000, updated: 1700000201000, archived: 1700000250000 } }, [
    userMsg('m7', 'alpha archived place', 1700000201000),
  ]),
  chat(S4, { title: 'Child note', parentID: S, time: { created: 1700000300000, updated: 1700000301000 } }, [
    userMsg('m8', 'alpha child hidden', 1700000301000),
  ]),
];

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
  // The goal runs on its own after every turn until somebody stops it. No model checks the answer here.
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

const knowledgeScenes: Scene[] = [
  { id: 'knowledge-sync-basic', chats: [chat(S)], steps: [
    sync({ sessionId: S, directory: dir }),
    sync({ sessionId: S, directory: dir, responseStyleInstruction: 'Be brief' }),
    sync({ sessionId: S, directory: dir, responseStyleInstruction: null }),
    sync({ sessionId: ` ${S} `, directory: ` ${dir} ` }),
    sync({ sessionId: 'ses_unknown01', directory: dir }),
    sync({ sessionId: S, directory: dir, responseStyleInstruction: 7 }),
    sync({ sessionId: S, directory: dir }),
  ] },
  { id: 'knowledge-sync-validation-raw', chats: [chat(S)], steps: [
    sync({}),
    sync({ sessionId: S }),
    sync({ directory: dir }),
    sync({ sessionId: 7, directory: dir }),
    sync({ sessionId: S, directory: '   ' }),
    sync([]),
    raw('POST', syncPath, '{'),
    raw('POST', syncPath, '{"sessionId":"ses_scene0001","directory":"/p/project"}', 'text/plain'),
    post(syncPath, { sessionId: S, directory: dir, responseStyleInstruction: 'x'.repeat(1024 * 1024 + 10) }),
    get(summaryPath(`?directory=${encodeURIComponent(dir)}`)),
  ] },
  { id: 'knowledge-summary-context', files: {
    [`data/${ctxDir}/context.json`]: ctxFile([note('n1', 'Note one'), note('n2', 'Note two')], [planItem('p1', 'Plan One')]),
  }, chats: [chat(S, { metadata: { openchamber: { project_context_pins: {
    notes: ['n1', 'missing'], plans: ['p1', 'missing-plan'],
    copies: [
      { kind: 'note', id: 'c1', body: 'Copy note', title: '' },
      { kind: 'plan', id: 'c2', body: 'Copy plan body', title: 'Copy plan' },
    ],
  } } } })], steps: [
    get(summaryPath()),
    get(summaryPath('?directory=%20')),
    get(summaryPath(`?directory=${encodeURIComponent(dir)}`)),
    get(summaryPath(`?directory=${encodeURIComponent('/tmp/unknown')}`)),
    get(summaryPath(`?directory=${encodeURIComponent(dir)}&sessionId=${S}`)),
    get(summaryPath(`?directory=${encodeURIComponent(dir)}&sessionId=ses_unknown01`)),
    get(summaryPath(`?directory=${encodeURIComponent(dir)}&sessionId=${S}`)),
  ] },
  { id: 'knowledge-pin', chats: [chat(S)], steps: [
    pin({ sessionId: S, directory: dir, kind: 'note', id: 'n1', pinned: true }),
    pin({ sessionId: S, directory: dir, kind: 'note', id: 'n1', pinned: true, copy: { body: 'Copy body', title: 'Copy title' } }),
    pin({ sessionId: S, directory: dir, kind: 'plan', id: 'p1', pinned: true }),
    pin({ sessionId: S, directory: dir, kind: 'note', id: 'n1', pinned: false }),
    pin({ sessionId: S, directory: dir, kind: 'plan', id: 'p1', pinned: false }),
    get(summaryPath(`?directory=${encodeURIComponent(dir)}&sessionId=${S}`)),
  ] },
  { id: 'knowledge-pin-validation', chats: [chat(S)], steps: [
    post(pinPath, []),
    post(pinPath, {}),
    pin({ sessionId: S, directory: dir, kind: 'note', id: 'n1', pinned: 'true' }),
    pin({ sessionId: S, directory: dir, kind: 'bad', id: 'n1', pinned: true }),
    pin({ sessionId: S, directory: dir, kind: 'note', id: 'n1', pinned: true, copy: { body: 'x' } }),
    raw('POST', pinPath, '{'),
    raw('POST', pinPath, '{"sessionId":"ses_scene0001","directory":"/p/project","kind":"note","id":"n1","pinned":true}', 'text/plain'),
    pin({ sessionId: 'ses_unknown01', directory: dir, kind: 'note', id: 'n1', pinned: true }),
    get(summaryPath(`?directory=${encodeURIComponent(dir)}`)),
  ] },
  { id: 'knowledge-pin-restart', quiet: quietRestart, files: { ...freshStart }, chats: [chat(S)], steps: [
    pin({ sessionId: S, directory: dir, kind: 'note', id: 'n1', pinned: true, copy: { body: 'Kept note', title: 'Kept' } }),
    pin({ sessionId: S, directory: dir, kind: 'plan', id: 'p1', pinned: true, copy: { body: 'Kept plan', title: 'Plan' } }),
    get(summaryPath(`?directory=${encodeURIComponent(dir)}&sessionId=${S}`)),
    { restart: 'stop' }, { sleep: 1200 },
    get(summaryPath(`?directory=${encodeURIComponent(dir)}&sessionId=${S}`)),
    { restart: 'kill' }, { sleep: 1200 },
    get(summaryPath(`?directory=${encodeURIComponent(dir)}&sessionId=${S}`)),
    pin({ sessionId: S, directory: dir, kind: 'note', id: 'n1', pinned: false }),
    get(summaryPath(`?directory=${encodeURIComponent(dir)}&sessionId=${S}`)),
  ] },
  { id: 'knowledge-damaged-old-context', files: {
    [`data/${ctxDir}/context.json`]: '{',
  }, chats: [chat(S, { metadata: { openchamber: { project_context_pins: { notes: ['n1'], plans: ['p1'] } } } })], steps: [
    get(summaryPath(`?directory=${encodeURIComponent(dir)}`)),
    get(summaryPath(`?directory=${encodeURIComponent(dir)}&sessionId=${S}`)),
    { file: `${ctxDir}/context.json`, json: ctxFile([note('n1', 'Recovered note')], [planItem('p1', 'Recovered plan')], { version: 1 }) },
    get(summaryPath(`?directory=${encodeURIComponent(dir)}&sessionId=${S}`)),
    get(summaryPath(`?directory=${encodeURIComponent(dir)}&sessionId=${S}`)),
    get(summaryPath(`?directory=${encodeURIComponent(dir)}`)),
  ] },
  { id: 'knowledge-agent-switch', chats: [chat(S)], steps: [
    post(`/api/session/${S}/agent`, { agent: 'build' }, { headers: { 'x-opencode-directory': dir } }),
    post(`/api/session/${S}/agent`, { agent: 'plan' }, { headers: { 'x-opencode-directory': encodeURIComponent(dir) } }),
    post(`/api/session/${S}/agent`, { agent: '' }, { headers: { 'x-opencode-directory': dir } }),
    post(`/api/session/${S}/agent`, { agent: 'build' }),
    post(`/api/session/${S}/agent`, { agent: 'build' }, { headers: { 'x-opencode-directory': '%E0%A4%A' } }),
    post(`/api/session/${S}/agent`, { agent: 7 }, { headers: { 'x-opencode-directory': dir } }),
    raw('POST', `/api/session/${S}/agent`, '{'),
    get(summaryPath(`?directory=${encodeURIComponent(dir)}`)),
  ] },
  { id: 'knowledge-roles', chats: [chat(S)], steps: [
    get(summaryPath(`?directory=${encodeURIComponent(dir)}`), { as: 'none' }),
    get(summaryPath(`?directory=${encodeURIComponent(dir)}`), { as: 'no origin' }),
    get(summaryPath(`?directory=${encodeURIComponent(dir)}`), { as: 'foreign origin' }),
    send('POST', syncPath, { sessionId: S, directory: dir }, { as: 'foreign origin' }),
    send('POST', syncPath, { sessionId: S, directory: dir }, { as: 'no origin' }),
    send('POST', pinPath, { sessionId: S, directory: dir, kind: 'note', id: 'n1', pinned: true }, { as: 'no origin' }),
    get(summaryPath(`?directory=${encodeURIComponent(dir)}&sessionId=${S}`)),
    { stream: 'knowledge-device', path: summaryPath(`?directory=${encodeURIComponent(dir)}`), as: 'device' },
    { stream: 'knowledge-hub', path: summaryPath(`?directory=${encodeURIComponent(dir)}`), as: 'hub' },
  ] },
];

const indexScenes: Scene[] = [
  { id: 'index-children-basic', chats: [
    chat(S, { title: 'Root' }),
    chat(S2, { parentID: S, metadata: { openchamber: { kind: 'workflow-agent' } } }),
    chat(S3, { parentID: S, metadata: { hidden: true, openchamber: { kind: 'workflow-agent' } } }),
    chat(S4, { parentID: S, time: { created: 1700000000000, updated: 1700000000000, archived: 1700000000500 } }),
    chat(S5, { metadata: { openchamber: { kind: 'operator-child', parentID: S } } }),
    chat(S6, { title: 'Other root' }),
    chat(S7, { parentID: 'ses_missing' }),
    chat(S8, { metadata: { openchamber: { kind: 'operator-child', parentID: S,
      remoteOwner: { hub: 'h', hubLabel: 'Hub', sessionId: 'ses_remote01', chosenByAuto: true } } } }),
  ], steps: [
    { sleep: 700 }, get(childrenPath), { sleep: 300 }, get(childrenPath), get(childrenPath),
  ] },
  { id: 'index-children-elsewhere', files: { 'project/inner/a.txt': 'a' }, chats: [
    chat(S), chat(S2, { parentID: S, directory: '/p/project/inner' }), chat(S3, { parentID: S, directory: '/p/gone' }),
  ], steps: [{ sleep: 700 }, get(childrenPath), get(`${childrenPath}?directory=%2Fp%2Fgone`), get(`${childrenPath}?directory=%2Fp%2Fother&x=1`)] },
  { id: 'index-events', chats: [
    chat(S, { title: 'Root' }),
    chat(S2, { parentID: S, metadata: { openchamber: { kind: 'workflow-agent' } } }),
  ], steps: [
    { sleep: 700 }, get(childrenPath),
    { opencode: { do: 'chat', chat: { id: S8, title: 'New child', directory: dir, parentID: S } } },
    emit('session.created', { sessionID: S8, parentID: S, title: 'New child' }),
    { sleep: 500 }, get(childrenPath),
    { opencode: { do: 'chat', chat: { id: S8, title: 'New child', directory: dir, parentID: S, metadata: { hidden: true } } } },
    emit('session.metadata.updated', { sessionID: S8, metadata: { hidden: true } }),
    { sleep: 500 }, get(childrenPath),
    emit('session.deleted', { sessionID: S2 }),
    { sleep: 400 }, get(childrenPath),
  ] },
  { id: 'index-archive-overlay', files: { 'data/sessions-archive.json': { [S2]: 1700000000000, [S5]: null } }, chats: [
    chat(S, { title: 'Root' }),
    chat(S2, { parentID: S }),
    chat(S5, { parentID: S, time: { created: 1700000000000, updated: 1700000000000, archived: 1700000000500 } }),
  ], steps: [
    { sleep: 700 }, get(childrenPath), { sleep: 300 }, get(childrenPath), { look: 'data/sessions-archive.json' }, get(childrenPath),
  ] },
  { id: 'index-damaged-archive', files: { 'data/sessions-archive.json': '{' }, chats: [
    chat(S, { title: 'Root' }), chat(S2, { parentID: S }),
  ], steps: [
    { sleep: 700 }, get(childrenPath), { sleep: 300 }, get(childrenPath), get(childrenPath),
  ] },
  { id: 'index-children-restart', quiet: quietRestart, files: { ...freshStart }, chats: [
    chat(S, { title: 'Root' }), chat(S2, { parentID: S, metadata: { openchamber: { kind: 'workflow-agent' } } }),
  ], steps: [
    { sleep: 700 }, get(childrenPath),
    { restart: 'stop' }, { sleep: 1500 }, get(childrenPath),
    { restart: 'kill' }, { sleep: 1500 }, get(childrenPath),
  ] },
  { id: 'index-children-concurrent', chats: [
    chat(S, { title: 'Root' }), chat(S2, { parentID: S }),
  ], steps: [
    { sleep: 700 }, { together: [get(childrenPath), get(childrenPath)] }, get(childrenPath),
    { sleep: 200 }, get(childrenPath), get(childrenPath),
  ] },
  { id: 'index-children-503-building', chats: [
    { do: 'answer', match: 'GET /api/session\\?limit=500', hang: true, times: 5 },
    chat(S, { title: 'Root' }), chat(S2, { parentID: S }),
  ], steps: [
    { sleep: 300 }, get(childrenPath), get(childrenPath), { sleep: 200 }, get(childrenPath), get(childrenPath),
  ] },
  { id: 'index-children-roles', chats: [
    chat(S, { title: 'Root' }), chat(S2, { parentID: S }),
  ], steps: [
    { sleep: 700 },
    get(childrenPath, { as: 'none' }),
    get(childrenPath, { as: 'no origin' }),
    get(childrenPath, { as: 'foreign origin' }),
    get(childrenPath),
    { stream: 'index-device', path: childrenPath, as: 'device' },
    { stream: 'index-hub', path: childrenPath, as: 'hub' },
  ] },
];

const searchScenes: Scene[] = [
  { id: 'search-on-queries', chats: searchChats, steps: [
    { sleep: 900 },
    get('/api/openchamber/message-search/status'),
    get(searchPath('alpha')),
    get(searchPath('ab')),
    get('/api/openchamber/message-search'),
    get(searchPath('alpha', 'role=assistant')),
    get(searchPath('alpha', 'role=user&order=asc&limit=2')),
    get(searchPath('alpha', `session=${S2}`)),
    get(searchPath('alpha', `directory=${encodeURIComponent(other)}`)),
    get(searchPath('alpha', 'lifecycle=archived')),
    get(searchPath('alpha', 'lifecycle=active')),
    get(searchPath('alpha', 'role=reasoning&order=weird&lifecycle=nope&before=bad&limit=0')),
    get(searchPath('beta')),
  ] },
  { id: 'search-paging', chats: searchChats, steps: [
    { sleep: 900 },
    get(searchPath('alpha', 'limit=2'), { keep: { p1: 'next' } }),
    get(`${searchPath('alpha', 'limit=2')}&before={{p1}}`, { keep: { p2: 'next' } }),
    get(`${searchPath('alpha', 'limit=2')}&before={{p2}}`),
    get(searchPath('alpha', 'order=asc&limit=2'), { keep: { p3: 'next' } }),
    get(`${searchPath('alpha', 'order=asc&limit=2')}&before={{p3}}`),
    get(sessionsPath('q=alpha&limit=1'), { keep: { s1: 'next' } }),
    get(sessionsPath('q=alpha&limit=1&before={{s1}}'), { keep: { s2: 'next' } }),
    get(sessionsPath('q=alpha&limit=1&before={{s2}}')),
  ] },
  { id: 'search-sessions-filters', chats: searchChats, steps: [
    { sleep: 900 },
    get(sessionsPath('q=alpha')),
    get(sessionsPath('q=alpha&role=assistant')),
    get(sessionsPath('q=alpha&role=user')),
    get(sessionsPath('q=alpha&lifecycle=archived')),
    get(sessionsPath('q=alpha&lifecycle=active')),
    get(sessionsPath(`q=alpha&directory=${encodeURIComponent(dir)}`)),
    get(sessionsPath(`q=alpha&directory=${encodeURIComponent(dir)}&directory=${encodeURIComponent(other)}`)),
    get(sessionsPath(`q=alpha&exclude=${S2}`)),
    get(sessionsPath('q=ab')),
    get(sessionsPath('q=')),
  ] },
  { id: 'search-validation', chats: searchChats, steps: [
    { sleep: 900 },
    get('/api/openchamber/message-search/sessions'),
    get(sessionsPath('q=alpha&limit=0')),
    get(sessionsPath('q=alpha&limit=101')),
    get(sessionsPath('q=alpha&limit=abc')),
    get(sessionsPath('q=alpha&role=reasoning')),
    get(sessionsPath('q=alpha&lifecycle=nope')),
    get(sessionsPath('q=alpha&before=bad')),
    get(sessionsPath('q=alpha&before=abc:def')),
    get(sessionsPath('q=alpha&before=12:')),
    get(sessionsPath(`q=alpha&${list(201, (i) => `exclude=s${i}`).join('&')}`)),
    get(searchPath('alpha', 'limit=abc')),
    get(searchPath('alpha', 'limit=0&role=reasoning&lifecycle=nope&order=bad&before=bad')),
  ] },
  { id: 'search-off', settings: { messageSearchEnabled: false }, chats: [searchChats[0] as Control], steps: [
    { sleep: 300 },
    get('/api/openchamber/message-search/status'),
    get(searchPath('alpha')),
    get(sessionsPath('q=alpha')),
    get('/api/openchamber/message-search/sessions'),
    del('/api/openchamber/message-search/index'),
    get('/api/openchamber/message-search/status'),
    get(searchPath('alpha')),
  ] },
  { id: 'search-delete-index', chats: searchChats, steps: [
    { sleep: 900 },
    get(searchPath('alpha')),
    { opencode: { do: 'stream', open: false } },
    { sleep: 200 },
    del('/api/openchamber/message-search/index'),
    get('/api/openchamber/message-search/status'),
    del('/api/openchamber/message-search/index'),
    get('/api/openchamber/message-search/status'),
    get(searchPath('alpha')),
  ] },
  { id: 'search-damaged-file', files: { 'data/message-search.sqlite': 'not a sqlite database' }, chats: searchChats, steps: [
    { sleep: 1000 },
    get('/api/openchamber/message-search/status'),
    get(searchPath('alpha')),
    get(sessionsPath('q=alpha')),
    { opencode: { do: 'stream', open: false } },
    { sleep: 200 },
    del('/api/openchamber/message-search/index'),
    get('/api/openchamber/message-search/status'),
    del('/api/openchamber/message-search/index'),
  ] },
  { id: 'search-restart', quiet: quietRestart, files: { ...freshStart }, chats: searchChats, steps: [
    { sleep: 900 },
    get(searchPath('alpha')),
    { restart: 'stop' }, { sleep: 1200 },
    get('/api/openchamber/message-search/status'),
    get(searchPath('alpha')),
    { restart: 'kill' }, { sleep: 1200 },
    get(searchPath('alpha')),
    get('/api/openchamber/message-search/status'),
  ] },
  { id: 'search-concurrent', chats: searchChats, steps: [
    { sleep: 900 },
    { together: [get(searchPath('alpha')), get(searchPath('alpha'))] },
    get(searchPath('beta')),
    get(sessionsPath('q=alpha')),
    { sleep: 100 },
    get(searchPath('alpha')),
  ] },
  { id: 'search-roles', chats: searchChats, steps: [
    { sleep: 900 },
    get('/api/openchamber/message-search/status', { as: 'none' }),
    get('/api/openchamber/message-search/status', { as: 'no origin' }),
    get('/api/openchamber/message-search/status', { as: 'foreign origin' }),
    get(searchPath('alpha'), { as: 'none' }),
    get(searchPath('alpha'), { as: 'no origin' }),
    get(searchPath('alpha'), { as: 'foreign origin' }),
    del('/api/openchamber/message-search/index', { as: 'foreign origin' }),
    { stream: 'search-device', path: '/api/openchamber/message-search/status', as: 'device' },
    { stream: 'search-hub', path: '/api/openchamber/message-search/status', as: 'hub' },
  ] },
];

export const scenes: Scene[] = [
  ...draftScenes, ...folderScenes, ...todoScenes, ...goalScenes, ...knowledgeScenes, ...indexScenes, ...searchScenes,
];

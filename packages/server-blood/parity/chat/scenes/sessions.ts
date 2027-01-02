import type { Json } from '../../model.ts';
import type { Ask, Scene, Step } from '../play.ts';
import type { Control } from '../opencode.ts';

const S = 'ses_scene0001';
const T = 'ses_scene0002';
const U = 'ses_scene0003';
const A = 'ses_scene0004';
const M = 'ses_missing';
const pid = (place: string) => `path_${Buffer.from(place).toString('base64url')}`;
const P = pid('/p/project');

const chat = (id = S, more: Record<string, Json> = {}) => ({
  do: 'chat' as const,
  chat: { id, title: 'Scene', directory: '/p/project', agent: 'build', model: { providerID: 'stub', id: 'alpha' },
    time: { created: 1700000000000, updated: 1700000000000 }, ...more },
});
const project = (path: string, more: Record<string, Json> = {}) => ({
  id: pid(path), path, label: path.slice(3), addedAt: 1700000000000, ...more,
});
const projects = (extra: Record<string, Json> = {}) => [
  project('/p/project', extra),
  project('/p/other'),
];
const settings = {
  projects: [project('/p/project'), project('/p/other')],
  activeProjectId: P,
  lastDirectory: '/p/project',
};
const roleScene = (id: string, steps: Step[], more: Partial<Scene> = {}): Scene => ({
  id, steps, ...more,
});
const post = (path: string, body?: Json, more: Partial<Ask> = {}): Ask => {
  const ask: Ask = { method: 'POST', path };
  if (body !== undefined) ask.body = body;
  return { ...ask, ...more };
};
const get = (path: string, more: Partial<Ask> = {}): Ask => ({ method: 'GET', path, ...more });
const raw = (path: string, more: Partial<Ask> = {}): Ask => ({ method: 'POST', path, raw: '{', ...more });
const fail = (match: string, times = 1, status = 500): Control => ({ do: 'answer', match, status, times });
const failGet = (id: string, times = 1) => fail(`^GET /api/session/${id}(\\?|$)`, times);
const failPatch = (id: string, times = 1) => fail(`^PATCH /api/session/${id}$`, times);
const failPrompt = (times = 1) => fail(`^POST /api/session/[^/]+/prompt$`, times);
const prompts = {
  reviewStart: 'Review {handoff}', reviewRules: 'Rules',
  feedbackToImplementer: 'Fix {review_feedback}', responseToReviewer: 'Reply {implementation_response}',
};
const runBody = (original = S, review = T, more: Record<string, Json> = {}) => ({
  originalSessionID: original, reviewSessionID: review, directory: '/p/project', prompts, ...more,
});
const linkEntry = {
  id: 'owner/repo#1', title: 'Bug', url: 'https://github.com/owner/repo/issues/1', kind: 'issue',
};
const archiveBody = (ids: Json, archivedAt?: Json): Json =>
  archivedAt === undefined ? { ids } : { ids, archivedAt };

export const scenes: Scene[] = [
  { id: 'sessions-heads', chats: [chat()], steps: [{ sleep: 1500 }, ...['/api/session', '/api/session?limit=1', '/api/session/active', '/api/session/ses_scene0001', '/api/session/ses_scene0001/message', '/api/session/ses_scene0001/inbox', '/api/auto-review', '/api/goals/objective/ses_scene0001', '/api/message-queue', '/api/openchamber/message-search?query=a', '/api/openchamber/message-search/status', '/api/openchamber/render/later', '/api/openchamber/session-index/children?parentID=ses_scene0001', '/api/openchamber/sessions/ses_scene0001/metadata', '/api/permission-auto-accept', '/api/session-drafts', '/api/session-folders', '/api/session-knowledge/summary', '/api/session-todos/ses_scene0001'].map((path): Ask => ({ method: 'HEAD', path }))] },
  {
    id: 'sessions-create-prompt-title',
    steps: [
      post('/api/openchamber/sessions', { projectId: P, prompt: 'Hello', title: 'Chat' }),
      post('/api/openchamber/sessions', { projectId: P, prompt: 'Hello', title: 'Chat' }),
      post('/api/openchamber/sessions', { directory: '/p/project', title: 'Empty' }),
    ],
  },
  {
    id: 'sessions-create-selection',
    steps: [
      post('/api/openchamber/sessions', { directory: '/p/project', prompt: 'Hi', model: 'stub/alpha', agent: 'build', variant: 'high' }),
      post('/api/openchamber/sessions', { directory: '/p/project', prompt: 'Hi', providerID: 'stub', modelID: 'beta', agent: 'plan', variant: 'low' }),
      post('/api/openchamber/sessions', { directory: '/p/project', prompt: 'Hi', model: 'stub/missing' }),
      post('/api/openchamber/sessions', { directory: '/p/project', prompt: 'Hi', model: 'stub/alpha', variant: 'nope' }),
      post('/api/openchamber/sessions', { directory: '/p/project', prompt: 'Hi', agent: 'ghost' }),
      post('/api/openchamber/sessions', { directory: '/p/project', prompt: 'Hi', agent: 'explore' }),
      post('/api/openchamber/sessions', { directory: '/p/project', model: 'stub/missing' }),
      post('/api/openchamber/sessions', { directory: '/p/project', prompt: 'Auto', model: 'openchamber/auto' }),
    ],
  },
  {
    id: 'sessions-create-validation',
    steps: [
      post('/api/openchamber/sessions', { projectId: pid('/p/nope'), prompt: 'Hi' }),
      post('/api/openchamber/sessions', { directory: '/p/nope', prompt: 'Hi' }),
      post('/api/openchamber/sessions', { prompt: 'Hi' }),
      post('/api/openchamber/sessions', { directory: '/p/project', prompt: 'Hi', worktree: {} }),
      post('/api/openchamber/sessions', { projectId: 'openchamber:chats', directory: '/p/project', prompt: 'Hi' }),
      post('/api/openchamber/sessions', { projectId: 'openchamber:chats', prompt: 'Hi', worktree: { name: 'x' } }),
      post('/api/openchamber/sessions', { projectId: 'openchamber:chats', prompt: 'Hi', pullRequest: { number: 1 } }),
      post('/api/openchamber/sessions', { directory: '/p/project', prompt: 'Goal', goalTokenBudget: 1000 }),
      post('/api/openchamber/sessions', { directory: '/p/project', goal: true, goalTokenBudget: 1000 }),
      post('/api/openchamber/sessions', { directory: '/p/project', prompt: 'Goal', goal: true, goalTokenBudget: 500 }),
      post('/api/openchamber/sessions', { directory: '/p/project', model: 'openchamber/auto' }),
      post('/api/openchamber/sessions', { directory: '/p/project', model: 'bad' }),
      post('/api/openchamber/sessions', { directory: '/p/project', providerID: 'stub' }),
      post('/api/openchamber/sessions', { directory: '/p/project', prompt: 'Goal', goal: true, goalTokenBudget: 100000001 }),
      post('/api/openchamber/sessions', { directory: '/p/project', prompt: 'Goal', goal: true, goalTokenBudget: 1000.5 }),
    ],
  },
  {
    id: 'sessions-create-defaults',
    settings: { ...settings, defaultModel: 'stub/beta', defaultAgent: 'plan', defaultVariant: 'low' },
    steps: [
      post('/api/openchamber/sessions', { directory: '/p/project', prompt: 'Defaults' }),
      post('/api/openchamber/sessions', { directory: '/p/project', title: 'Empty defaults' }),
    ],
  },
  {
    id: 'sessions-create-project-defaults',
    settings: { projects: projects({ defaultModel: 'stub/beta', defaultAgent: 'plan', defaultVariant: 'high' }) },
    steps: [
      post('/api/openchamber/sessions', { projectId: P, prompt: 'Project defaults' }),
      post('/api/openchamber/sessions', { directory: '/p/other', prompt: 'Other project' }),
    ],
  },
  {
    id: 'sessions-create-chats',
    settings: { chatsDefaultModel: 'stub/beta', chatsDefaultAgent: 'plan', chatsDefaultVariant: 'low' },
    steps: [
      post('/api/openchamber/sessions', { projectId: 'openchamber:chats', prompt: 'In a chat' }),
      post('/api/openchamber/sessions', { projectId: 'openchamber:chats', title: 'Empty chat' }),
      post('/api/openchamber/sessions', { projectId: 'openchamber:chats', prompt: 'Refused', worktree: { name: 'x' } }),
    ],
  },
  {
    id: 'sessions-create-last-selected',
    settings: { lastSelectedModel: 'stub/beta' },
    steps: [
      { opencode: { do: 'set', path: '/api/config', body: [] } },
      post('/api/openchamber/sessions', { directory: '/p/project', prompt: 'Last selected' }),
      post('/api/openchamber/sessions', { directory: '/p/project', prompt: 'Last selected' }),
    ],
  },
  {
    id: 'sessions-create-errors',
    steps: [
      { opencode: fail('^POST /api/session$') },
      post('/api/openchamber/sessions', { directory: '/p/project', prompt: 'Create fails' }),
      { opencode: failPrompt() },
      post('/api/openchamber/sessions', { directory: '/p/project', prompt: 'Prompt fails' }),
      raw('/api/openchamber/sessions', { body: { directory: '/p/project' } }),
      post('/api/openchamber/sessions', { directory: '/p/project', prompt: 'Repeated' }),
      post('/api/openchamber/sessions', { directory: '/p/project', prompt: 'Repeated' }),
    ],
  },
  {
    id: 'sessions-send',
    chats: [chat(S, { title: 'Existing', model: { providerID: 'stub', id: 'alpha', variant: 'high' } })],
    steps: [
      post(`/api/openchamber/sessions/${S}/send`, { projectId: P, prompt: 'Hello' }),
      post(`/api/openchamber/sessions/${S}/send`, { projectId: P, prompt: 'Hello' }),
      post(`/api/openchamber/sessions/${S}/send`, { projectId: P, prompt: 'Pick', model: 'stub/beta', agent: 'plan', variant: 'low' }),
      post(`/api/openchamber/sessions/${S}/send`, { directory: '/p/project', prompt: 'Directory only' }),
      post(`/api/openchamber/sessions/${M}/send`, { projectId: P, prompt: 'Missing session' }),
    ],
  },
  {
    id: 'sessions-send-errors',
    chats: [chat(S)],
    steps: [
      post(`/api/openchamber/sessions/${S}/send`, { projectId: P }),
      post(`/api/openchamber/sessions/${S}/send`, { projectId: P, prompt: 'Hi', model: 'stub/missing' }),
      post(`/api/openchamber/sessions/${S}/send`, { projectId: P, prompt: 'Hi', agent: 'ghost' }),
      post(`/api/openchamber/sessions/${S}/send`, { projectId: P, prompt: 'Hi', agent: 'explore' }),
      post(`/api/openchamber/sessions/${S}/send`, { projectId: P, prompt: 'Hi', model: 'stub/alpha', variant: 'nope' }),
      post(`/api/openchamber/sessions/${S}/send`),
      raw(`/api/openchamber/sessions/${S}/send`, { body: { directory: '/p/project', prompt: 'Broken' } }),
      { opencode: failPrompt() },
      post(`/api/openchamber/sessions/${S}/send`, { projectId: P, prompt: 'Boom' }),
      post(`/api/openchamber/sessions/${S}/send`, { projectId: P, prompt: 'Boom' }),
    ],
  },
  {
    id: 'sessions-fork',
    chats: [chat(S, { title: 'Original', model: { providerID: 'stub', id: 'beta', variant: 'low' },
      metadata: { openchamber: { btwSessionID: 'ses_scene0009' }, note: 'keep' }, permissions: [{ action: 'bash', resource: '*', effect: 'ask' }] })],
    steps: [
      post(`/api/openchamber/sessions/${S}/fork`, { projectId: P, prompt: 'Forked', messageId: 'msg_seed0001' }),
      post(`/api/openchamber/sessions/${S}/fork`, { projectId: P, prompt: 'Forked', messageId: 'msg_seed0001' }),
    ],
  },
  {
    id: 'sessions-fork-errors',
    chats: [chat(S)],
    steps: [
      post(`/api/openchamber/sessions/${S}/fork`, { projectId: P }),
      post(`/api/openchamber/sessions/${M}/fork`, { projectId: P, prompt: 'Missing' }),
      { opencode: fail(`^POST /api/session/${S}/fork$`) },
      post(`/api/openchamber/sessions/${S}/fork`, { projectId: P, prompt: 'Fail fork' }),
      { opencode: failPrompt() },
      post(`/api/openchamber/sessions/${S}/fork`, { projectId: P, prompt: 'Fail prompt' }),
      raw(`/api/openchamber/sessions/${S}/fork`, { body: { directory: '/p/project', prompt: 'Broken' } }),
    ],
  },
  {
    id: 'sessions-links',
    chats: [chat(S)],
    steps: [
      post(`/api/openchamber/sessions/${S}/links`, { entries: [linkEntry], linked: true }),
      post(`/api/openchamber/sessions/${S}/links`, { entries: [linkEntry], linked: true }),
      post(`/api/openchamber/sessions/${S}/links`, { entries: [linkEntry], linked: false }),
      post(`/api/openchamber/sessions/${S}/links`, { entries: [{ id: 'link:https://example.com/docs', title: 'Docs', url: 'https://example.com/docs', kind: 'external' }], linked: true }),
      get(`/api/openchamber/sessions/${S}/metadata?directory=%2Fp%2Fproject`),
      post(`/api/openchamber/sessions/${S}/links`, { extension: {} }),
      post(`/api/openchamber/sessions/${S}/links`, { extension: { id: 'missing', storageId: 'st' }, operation: 'link',
        entry: { id: 'guest:1', title: 'Ext', url: 'https://example.com', kind: 'guest', identifier: '1' } }),
    ],
  },
  {
    id: 'sessions-links-errors',
    chats: [chat(S)],
    steps: [
      post(`/api/openchamber/sessions/${S}/links`, {}),
      post(`/api/openchamber/sessions/${S}/links`, { entries: 'x', linked: true }),
      post(`/api/openchamber/sessions/${S}/links`, { entries: [linkEntry] }),
      post(`/api/openchamber/sessions/${S}/links`, { entries: [linkEntry], linked: true, directory: '/p/project' }),
      post(`/api/openchamber/sessions/${M}/links`, { entries: [linkEntry], linked: true }),
      { opencode: failPatch(S) },
      post(`/api/openchamber/sessions/${S}/links`, { entries: [linkEntry], linked: true }),
      { opencode: failGet(S) },
      post(`/api/openchamber/sessions/${S}/links`, { entries: [linkEntry], linked: true }),
      raw(`/api/openchamber/sessions/${S}/links`, { body: { entries: [linkEntry], linked: true } }),
      post(`/api/openchamber/sessions/${S}/links`, { entries: [linkEntry], linked: true }),
    ],
  },
  {
    id: 'sessions-metadata',
    chats: [chat(S, { metadata: { openchamber: { theme: 'dark', nested: { a: 1 } }, alias: 'old' } })],
    steps: [
      get(`/api/openchamber/sessions/${S}/metadata?directory=%2Fp%2Fproject`),
      get(`/api/openchamber/sessions/${M}/metadata`),
      post(`/api/openchamber/sessions/${S}/metadata`, { patch: { openchamber: { theme: 'light', nested: { b: 2 } }, alias: null } }),
      get(`/api/openchamber/sessions/${S}/metadata?directory=%2Fp%2Fproject`),
      post(`/api/openchamber/sessions/${S}/metadata`, { patch: { openchamber: { theme: 'light', nested: { b: 2 } }, alias: null } }),
      post(`/api/openchamber/sessions/${S}/metadata`, { patch: { openchamber: { nested: { a: null, b: 3 } } } }),
      get(`/api/openchamber/sessions/${S}/metadata?directory=%2Fp%2Fproject`),
    ],
  },
  {
    id: 'sessions-metadata-errors',
    chats: [chat(S)],
    steps: [
      post(`/api/openchamber/sessions/${S}/metadata`, {}),
      post(`/api/openchamber/sessions/${S}/metadata`, { patch: [] }),
      post(`/api/openchamber/sessions/${M}/metadata`, { patch: { a: 1 } }),
      { opencode: failGet(S) },
      get(`/api/openchamber/sessions/${S}/metadata`),
      { opencode: failPatch(S) },
      post(`/api/openchamber/sessions/${S}/metadata`, { patch: { a: 1 } }),
      raw(`/api/openchamber/sessions/${S}/metadata`, { body: { patch: { a: 1 } } }),
      post(`/api/openchamber/sessions/${S}/metadata`, { patch: { a: 1 } }),
    ],
  },
  {
    id: 'sessions-metadata-compare',
    chats: [chat(S, { metadata: { a: 1 } })],
    steps: [
      post(`/api/openchamber/sessions/${S}/metadata/compare-and-set`, { patch: { a: 2, b: 'x' }, expected: { a: 1 }, directory: '/p/project' }),
      post(`/api/openchamber/sessions/${S}/metadata/compare-and-set`, { patch: { a: 2, b: 'x' }, expected: { a: 1 }, directory: '/p/project' }),
      post(`/api/openchamber/sessions/${S}/metadata/compare-and-set`, { patch: { a: 3 }, expected: { a: 2, b: 'x' } }),
      post(`/api/openchamber/sessions/${S}/metadata/compare-and-set`, { patch: { a: null }, expected: { a: 3, b: 'x' } }),
      post(`/api/openchamber/sessions/${M}/metadata/compare-and-set`, { patch: { x: 1 }, expected: {} }),
    ],
  },
  {
    id: 'sessions-metadata-compare-errors',
    chats: [chat(S)],
    steps: [
      post(`/api/openchamber/sessions/${S}/metadata/compare-and-set`, { expected: {} }),
      post(`/api/openchamber/sessions/${S}/metadata/compare-and-set`, { patch: { a: 1 } }),
      post(`/api/openchamber/sessions/${S}/metadata/compare-and-set`, { patch: { a: 1 }, expected: null }),
      post(`/api/openchamber/sessions/${S}/metadata/compare-and-set`, { patch: [], expected: {} }),
      post(`/api/openchamber/sessions/${S}/metadata/compare-and-set`, { patch: {}, expected: [] }),
      raw(`/api/openchamber/sessions/${S}/metadata/compare-and-set`, { body: { patch: {}, expected: {} } }),
      { opencode: failGet(S) },
      post(`/api/openchamber/sessions/${S}/metadata/compare-and-set`, { patch: {}, expected: {} }),
      { opencode: failPatch(S) },
      post(`/api/openchamber/sessions/${S}/metadata/compare-and-set`, { patch: { a: 1 }, expected: {} }),
      post(`/api/openchamber/sessions/${S}/metadata/compare-and-set`, { patch: { a: 1 }, expected: {} }),
    ],
  },
  {
    id: 'sessions-archive',
    chats: [chat(S), chat(T)],
    steps: [
      post('/api/openchamber/sessions/archive', { ids: [S], archivedAt: 1700000000000 }),
      post('/api/openchamber/sessions/archive', { ids: [S], archivedAt: 1700000000000 }),
      post('/api/openchamber/sessions/archive', { ids: [S, M] }),
      post('/api/openchamber/sessions/archive', { ids: [M] }),
      { opencode: failPatch(T) },
      post('/api/openchamber/sessions/archive', { ids: [T] }),
      post('/api/openchamber/sessions/archive', {}),
      post('/api/openchamber/sessions/archive', { ids: [] }),
      post('/api/openchamber/sessions/archive', { ids: 'x' }),
      post('/api/openchamber/sessions/archive', { ids: [''] }),
      post('/api/openchamber/sessions/archive', { ids: [S], archivedAt: 0 }),
      post('/api/openchamber/sessions/archive', { ids: [S], archivedAt: 1.5 }),
      post('/api/openchamber/sessions/archive', { ids: [S], archivedAt: 'x' }),
      post('/api/openchamber/sessions/archive', { ids: Array.from({ length: 501 }, (_, i) => `ses_${i}`) }),
      raw('/api/openchamber/sessions/archive', { body: { ids: [S] } }),
    ],
  },
  {
    id: 'sessions-unarchive',
    chats: [chat(S, { time: { created: 1700000000000, updated: 1700000000000, archived: 1700000000000 } }), chat(T)],
    steps: [
      post('/api/openchamber/sessions/unarchive', { ids: [S] }),
      post('/api/openchamber/sessions/unarchive', { ids: [S] }),
      post('/api/openchamber/sessions/unarchive', { ids: [S, M] }),
      { opencode: failPatch(T) },
      post('/api/openchamber/sessions/unarchive', { ids: [T] }),
      post('/api/openchamber/sessions/unarchive', {}),
      post('/api/openchamber/sessions/unarchive', { ids: [] }),
      post('/api/openchamber/sessions/unarchive', { ids: [''] }),
      post('/api/openchamber/sessions/unarchive', { ids: 5 }),
      raw('/api/openchamber/sessions/unarchive', { body: { ids: [S] } }),
    ],
  },
  {
    id: 'sessions-delete-if-archived',
    chats: [
      chat(S, { time: { created: 1700000000000, updated: 1700000000000, archived: 1700000000000 } }),
      chat(T, { title: 'Active' }),
      chat(U, { title: 'Recent', time: { created: 1700000000000, updated: 1700000000000, archived: 1800000000000 } }),
      chat(A, { title: 'Failing', time: { created: 1700000000000, updated: 1700000000000, archived: 1700000000000 } }),
    ],
    steps: [
      post(`/api/openchamber/sessions/${S}/delete-if-archived`, { archivedBefore: 1700000000001 }),
      post(`/api/openchamber/sessions/${S}/delete-if-archived`, { archivedBefore: 1700000000001 }),
      post(`/api/openchamber/sessions/${T}/delete-if-archived`, { archivedBefore: 1800000000000 }),
      post(`/api/openchamber/sessions/${U}/delete-if-archived`, { archivedBefore: 1700000000000 }),
      post(`/api/openchamber/sessions/${M}/delete-if-archived`, { archivedBefore: 1800000000000 }),
      post(`/api/openchamber/sessions/${T}/delete-if-archived`, {}),
      post(`/api/openchamber/sessions/${T}/delete-if-archived`, { archivedBefore: 0 }),
      post(`/api/openchamber/sessions/${T}/delete-if-archived`, { archivedBefore: -1 }),
      post(`/api/openchamber/sessions/${T}/delete-if-archived`, { archivedBefore: 1.5 }),
      post(`/api/openchamber/sessions/${T}/delete-if-archived`, { archivedBefore: 'x' }),
      post(`/api/openchamber/sessions/${T}/delete-if-archived`, { archivedBefore: 1700000000000, directory: 5 }),
      raw(`/api/openchamber/sessions/${T}/delete-if-archived`, { body: { archivedBefore: 1800000000000 } }),
      { opencode: failGet(A) },
      post(`/api/openchamber/sessions/${A}/delete-if-archived`, { archivedBefore: 1700000000001 }),
      { opencode: fail(`^DELETE /api/session/${A}$`) },
      post(`/api/openchamber/sessions/${A}/delete-if-archived`, { archivedBefore: 1700000000001 }),
    ],
  },
  {
    id: 'sessions-delete-if-archived-overlay',
    files: { 'data/sessions-archive.json': { [A]: 1700000000000 } },
    chats: [chat(A), fail(`^PATCH /api/session/${A}$`, 100)],
    steps: [
      { sleep: 200 },
      post(`/api/openchamber/sessions/${A}/delete-if-archived`, { archivedBefore: 1700000000001 }),
      post(`/api/openchamber/sessions/${A}/delete-if-archived`, { archivedBefore: 1700000000001 }),
    ],
  },
  {
    id: 'sessions-archive-overlay',
    files: { 'data/sessions-archive.json': { [A]: 1700000000000, [S]: 1700000000000 } },
    chats: [chat(A), chat(S), fail('^PATCH /api/session/', 2)],
    steps: [
      { sleep: 400 },
      post('/api/openchamber/sessions/archive', archiveBody([A], 1700000000005)),
      post('/api/openchamber/sessions/unarchive', archiveBody([S])),
      { look: 'data/sessions-archive.json' },
    ],
  },
  roleScene('sessions-roles', [
    get(`/api/openchamber/sessions/${S}/metadata`),
    get(`/api/openchamber/sessions/${S}/metadata`, { as: 'none' }),
    get(`/api/openchamber/sessions/${S}/metadata`, { as: 'device' }),
    get(`/api/openchamber/sessions/${S}/metadata`, { as: 'hub' }),
    get(`/api/openchamber/sessions/${S}/metadata`, { as: 'no origin' }),
    get(`/api/openchamber/sessions/${S}/metadata`, { as: 'foreign origin' }),
    post('/api/openchamber/sessions/archive', { ids: [M] }),
    post('/api/openchamber/sessions/archive', { ids: [M] }, { as: 'none' }),
    post('/api/openchamber/sessions/archive', { ids: [M] }, { as: 'device' }),
    post('/api/openchamber/sessions/archive', { ids: [M] }, { as: 'hub' }),
    post('/api/openchamber/sessions/archive', { ids: [M] }, { as: 'no origin' }),
    post('/api/openchamber/sessions/archive', { ids: [M] }, { as: 'foreign origin' }),
  ], { chats: [chat(S)] }),
  {
    id: 'compact-read',
    files: { 'data/sessions-unread.json': { since: 1700000000000 } },
    chats: [chat(S, { time: { created: 1700000000000, updated: 1700000000000, idle: 1700000000100, viewed: 1700000000200 } })],
    steps: [
      get('/api/session/active'),
      post(`/api/session/${S}/compact`, {}),
      { sleep: 100 },
      get('/api/session/active'),
      { opencode: { do: 'compact', id: S } },
      { until: { sent: `POST /api/session/${S}/view` } },
      get('/api/session/active'),
    ],
  },
  {
    id: 'compact-unread',
    files: { 'data/sessions-unread.json': { since: 1700000000000 } },
    chats: [chat(S, { time: { created: 1700000000000, updated: 1700000000000, idle: 1700000000100, viewed: 1700000000050 } })],
    steps: [
      get('/api/session/active'),
      post(`/api/session/${S}/compact`, {}),
      { sleep: 100 },
      get('/api/session/active'),
      { opencode: { do: 'compact', id: S } },
      { sleep: 150 },
      get('/api/session/active'),
      { opencode: { do: 'emit', type: 'session.step.started', data: { sessionID: S }, directory: '/p/project' } },
      { sleep: 100 },
      get('/api/session/active'),
    ],
  },
  {
    id: 'compact-failed',
    files: { 'data/sessions-unread.json': { since: 1700000000000 } },
    chats: [chat(S, { time: { created: 1700000000000, updated: 1700000000000, idle: 1700000000100, viewed: 1700000000200 } })],
    steps: [
      post(`/api/session/${S}/compact`, {}),
      { sleep: 100 },
      get('/api/session/active'),
      { opencode: { do: 'compact', id: S, outcome: 'failed' } },
      { until: { sent: `POST /api/session/${S}/view` } },
      get('/api/session/active'),
    ],
  },
  {
    id: 'compact-visible',
    files: { 'data/sessions-unread.json': { since: 1700000000000 } },
    chats: [chat(S, { time: { created: 1700000000000, updated: 1700000000000, idle: 1700000000100, viewed: 1700000000200 } })],
    steps: [
      post(`/api/session/${S}/compact`, {}),
      { sleep: 100 },
      get('/api/session/active'),
      { opencode: { do: 'emit', type: 'session.step.started', data: { sessionID: S }, directory: '/p/project' } },
      { sleep: 100 },
      get('/api/session/active'),
      { opencode: { do: 'end', id: S, outcome: 'succeeded' } },
      { sleep: 100 },
      get('/api/session/active'),
    ],
  },
  {
    id: 'compact-pending',
    files: { 'data/sessions-unread.json': { since: 1700000000000 } },
    chats: [chat(S, { time: { created: 1700000000000, updated: 1700000000000, idle: 1700000000100, viewed: 1700000000200 } })],
    steps: [
      { opencode: { do: 'start', id: S } },
      post(`/api/session/${S}/compact`, {}),
      { sleep: 100 },
      get('/api/session/active'),
      { opencode: { do: 'end', id: S, text: 'Done' } },
      { sleep: 150 },
      get('/api/session/active'),
      { opencode: { do: 'compact', id: S } },
      { until: { sent: `POST /api/session/${S}/view` } },
      get('/api/session/active'),
    ],
  },
  {
    id: 'compact-errors',
    files: { 'data/sessions-unread.json': { since: 1700000000000 } },
    chats: [chat(S, { time: { created: 1700000000000, updated: 1700000000000, idle: 1700000000100, viewed: 1700000000200 } }),
      fail(`^POST /api/session/${S}/compact$`, 2)],
    steps: [
      post(`/api/session/${S}/compact`, {}),
      post(`/api/session/${S}/compact`, {}),
      get('/api/session/active'),
      raw(`/api/session/${S}/compact`, { body: {} }),
      { sleep: 100 },
      get('/api/session/active'),
      { opencode: { do: 'compact', id: S } },
      { until: { sent: `POST /api/session/${S}/view` } },
      get('/api/session/active'),
    ],
  },
  roleScene('compact-roles', [
    get('/api/session/active'),
    get('/api/session/active', { as: 'none' }),
    get('/api/session/active', { as: 'device' }),
    get('/api/session/active', { as: 'hub' }),
    get('/api/session/active', { as: 'no origin' }),
    get('/api/session/active', { as: 'foreign origin' }),
    post(`/api/session/${M}/compact`, {}),
    post(`/api/session/${M}/compact`, {}, { as: 'none' }),
    post(`/api/session/${M}/compact`, {}, { as: 'device' }),
    post(`/api/session/${M}/compact`, {}, { as: 'hub' }),
    post(`/api/session/${M}/compact`, {}, { as: 'no origin' }),
    post(`/api/session/${M}/compact`, {}, { as: 'foreign origin' }),
  ], { chats: [chat(S)] }),
  {
    id: 'permission-read-write',
    chats: [
      chat(S, { metadata: { permissions: { mode: 'auto' } } }),
      chat(T, { metadata: { permissions: { mode: 'ask' } } }),
      chat(U),
    ],
    steps: [
      get('/api/permission-auto-accept'),
      get('/api/permission-auto-accept'),
      { method: 'PUT', path: `/api/permission-auto-accept/sessions/${S}`, body: { mode: 'safety', enabled: true, directory: '/p/project' } },
      { method: 'PUT', path: `/api/permission-auto-accept/sessions/${S}`, body: { enabled: false } },
      { method: 'PUT', path: `/api/permission-auto-accept/sessions/${S}`, body: { enabled: true } },
      { method: 'PUT', path: `/api/permission-auto-accept/sessions/${S}`, body: { mode: 'auto' } },
      get('/api/permission-auto-accept'),
      { method: 'PUT', path: `/api/permission-auto-accept/sessions/${M}`, body: { mode: 'auto' } },
      { method: 'PUT', path: `/api/permission-auto-accept/sessions/${S}`, body: { mode: 'always' } },
      { method: 'PUT', path: `/api/permission-auto-accept/sessions/${S}`, body: {} },
      { method: 'PUT', path: `/api/permission-auto-accept/sessions/${S}`, body: [] },
      raw(`/api/permission-auto-accept/sessions/${S}`, { method: 'PUT', body: { mode: 'auto' } }),
      { method: 'PUT', path: `/api/permission-auto-accept/sessions/${S}`, body: { mode: 'auto' } },
    ],
  },
  {
    id: 'permission-list-fails',
    chats: [chat(S, { metadata: { permissions: { mode: 'auto' } } }), fail('^GET /api/session(\\?|$)', 100)],
    steps: [
      get('/api/permission-auto-accept'),
      { method: 'PUT', path: `/api/permission-auto-accept/sessions/${S}`, body: { mode: 'safety' } },
      get('/api/permission-auto-accept'),
      { method: 'PUT', path: `/api/permission-auto-accept/sessions/${S}`, body: { mode: 'safety' } },
    ],
  },
  {
    id: 'permission-put-errors',
    chats: [chat(S)],
    steps: [
      { opencode: failPatch(S) },
      { method: 'PUT', path: `/api/permission-auto-accept/sessions/${S}`, body: { mode: 'auto' } },
      { opencode: failGet(S) },
      { method: 'PUT', path: `/api/permission-auto-accept/sessions/${S}`, body: { mode: 'auto' } },
      { method: 'PUT', path: `/api/permission-auto-accept/sessions/${S}`, body: { mode: 'auto' } },
      raw(`/api/permission-auto-accept/sessions/${S}`, { method: 'PUT', body: { mode: 'auto' } }),
      { method: 'PUT', path: `/api/permission-auto-accept/sessions/${M}`, body: { mode: 'auto' } },
      { method: 'PUT', path: `/api/permission-auto-accept/sessions/${S}`, body: { mode: 'auto' } },
    ],
  },
  roleScene('permission-roles', [
    get('/api/permission-auto-accept'),
    get('/api/permission-auto-accept', { as: 'none' }),
    get('/api/permission-auto-accept', { as: 'device' }),
    get('/api/permission-auto-accept', { as: 'hub' }),
    get('/api/permission-auto-accept', { as: 'no origin' }),
    get('/api/permission-auto-accept', { as: 'foreign origin' }),
    { method: 'PUT', path: `/api/permission-auto-accept/sessions/${M}`, body: { mode: 'auto' } },
    { method: 'PUT', path: `/api/permission-auto-accept/sessions/${M}`, body: { mode: 'auto' }, as: 'none' },
    { method: 'PUT', path: `/api/permission-auto-accept/sessions/${M}`, body: { mode: 'auto' }, as: 'device' },
    { method: 'PUT', path: `/api/permission-auto-accept/sessions/${M}`, body: { mode: 'auto' }, as: 'hub' },
    { method: 'PUT', path: `/api/permission-auto-accept/sessions/${M}`, body: { mode: 'auto' }, as: 'no origin' },
    { method: 'PUT', path: `/api/permission-auto-accept/sessions/${M}`, body: { mode: 'auto' }, as: 'foreign origin' },
  ], { chats: [chat(S)] }),
  {
    id: 'review-list-start',
    steps: [
      { opencode: fail('^GET /api/session/active', 100) },
      get('/api/auto-review'),
      post('/api/auto-review/runs', runBody(S, T, { handoff: { text: 'Handoff', instructions: 'Instr' } })),
      get('/api/auto-review'),
      post('/api/auto-review/runs', runBody(S, T, { handoff: { text: 'Handoff', instructions: 'Instr' } })),
      { method: 'DELETE', path: `/api/auto-review/runs/${S}` },
      get('/api/auto-review'),
      { method: 'DELETE', path: `/api/auto-review/runs/${S}` },
      post('/api/auto-review/runs', runBody(T, S)),
      { method: 'DELETE', path: `/api/auto-review/runs/${T}` },
      get('/api/auto-review'),
    ],
  },
  {
    id: 'review-holds-the-queue', settings: { sessionRecapEnabled: false, sessionSuggestionEnabled: false },
    chats: [chat(S), chat(T)],
    steps: [
      post('/api/auto-review/runs', runBody(S, T, { handoff: { text: 'Handoff', instructions: 'Instr' } }), { aside: true }), { sleep: 1200 }, get('/api/auto-review'),
      post(`/api/message-queue/sessions/${S}/items`, { item: { id: 'held-item', createdAt: 1, content: 'Wait for the review', text: 'Wait for the review', sendConfig: { providerID: 'stub', modelID: 'alpha', agent: 'build' } }, directory: '/p/project' }),
      { opencode: { do: 'end', id: S, text: 'Handed over.' } }, { sleep: 3000 }, get('/api/message-queue'), { opencode: { do: 'start', id: T } }, { sleep: 1500 }, get('/api/message-queue'), get('/api/auto-review'),
      { method: 'DELETE', path: `/api/auto-review/runs/${S}` },
      { sleep: 2500 }, get('/api/message-queue'), get('/api/auto-review'),
    ],
  },
  {
    id: 'review-errors',
    steps: [
      post('/api/auto-review/runs', {}),
      post('/api/auto-review/runs', runBody(S, S)),
      post('/api/auto-review/runs', runBody(S, T, { directory: '' })),
      post('/api/auto-review/runs', runBody(S, T, { prompts: { reviewStart: 'x', reviewRules: 'y' } })),
      { method: 'DELETE', path: '/api/auto-review/runs/bad' },
      { method: 'DELETE', path: `/api/auto-review/runs/${M}` },
      raw('/api/auto-review/runs', { body: runBody(S, T) }),
    ],
  },
  {
    id: 'review-corrupt-file',
    files: { 'data/auto-review.json': '{broken' },
    steps: [
      get('/api/auto-review'),
      get('/api/auto-review'),
    ],
  },
  roleScene('review-roles', [
    get('/api/auto-review'),
    get('/api/auto-review', { as: 'none' }),
    get('/api/auto-review', { as: 'device' }),
    get('/api/auto-review', { as: 'hub' }),
    get('/api/auto-review', { as: 'no origin' }),
    get('/api/auto-review', { as: 'foreign origin' }),
    post('/api/auto-review/runs', {}),
    post('/api/auto-review/runs', {}, { as: 'none' }),
    post('/api/auto-review/runs', {}, { as: 'device' }),
    post('/api/auto-review/runs', {}, { as: 'hub' }),
    post('/api/auto-review/runs', {}, { as: 'no origin' }),
    post('/api/auto-review/runs', {}, { as: 'foreign origin' }),
  ]),
];

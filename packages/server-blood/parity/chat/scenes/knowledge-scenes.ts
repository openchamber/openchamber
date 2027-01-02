import type { Json } from '../../model.ts';
import type { Control } from '../opencode.ts';
import type { Ask, Scene } from '../play.ts';
import { S, S2, S3, S4, S5, S6, S7, S8, chat, del, dir, emit, freshStart, get, list, other, pid, post, quietRestart, raw, send } from './kit.ts';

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
const userMsg = (id: string, text: string, created: number): Json => ({ id, type: 'user', text, time: { created } });
const assistantMsg = (id: string, text: string, created: number, completed: number): Json => ({
  id, type: 'assistant', content: [{ type: 'text', text }], time: { created, completed },
});
const searchChats: [Control, ...Control[]] = [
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
  { id: 'search-off', settings: { messageSearchEnabled: false }, chats: [searchChats[0]], steps: [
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
  ...knowledgeScenes, ...indexScenes, ...searchScenes,
];

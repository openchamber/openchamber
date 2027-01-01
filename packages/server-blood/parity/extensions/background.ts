// Work a service does without a request: services that always run, schedules, session events, changed files,
// notification channels, and what a service reads from OpenCode itself. The service keeps a diary in its data folder.
import type { Json } from '../model.ts';
import { diaryProgram, seedFiles, withFiles } from './fixtures.ts';
import { del, get, post, put, send, type Scene, type Step } from './scenes.ts';

const on = (id: string, granted: string[], more: Partial<Step> = {}) => put(`/api/guests/${id}/capabilities`, { granted }, more);
const call = (id: string, path: string, more: Partial<Step> = {}) => post(`/api/guests/${id}/service/request`, { method: 'GET', path }, more);
const event = (n: number, type: string, data: Record<string, Json>): Json => ({ id: `evt_${n}`, type, created: 1_700_000_000_000 + n, data, location: { directory: '/p/project' } });
const quiet = (events: Json[], settle = 900): Step => get('/api/guests/diary/service/status', { events, settle });
const session = (id: string, more: Record<string, Json> = {}) => ({ [`GET /api/session/${id}`]: { body: { data: { id, title: `About ${id}`, location: { directory: '/p/project' }, projectID: 'project', time: { created: 1, updated: 2 }, ...more } } } });
const read = (path: string, more = '') => call('diary', `/opencode?path=${encodeURIComponent(path)}${more}`);

export const background = (): Scene[] => [
  {
    id: 'services hear session events',
    files: seedFiles('diary', { name: 'Diary', service: true, diary: true, events: ['turn-finished', 'turn-failed', 'permission-asked', 'question-asked', 'turn-started', 'session-created', 'session-archived', 'session-deleted'] }),
    opencode: {
      ...session('ses_a', { metadata: { openchamber: { linked_issues: [{ id: 'I1', kind: 'issue', url: 'https://github.com/a/b/issues/1', number: 1, provider: 'github' }, { id: 'broken' }] } } }),
      ...session('ses_child', { parentID: 'ses_a' }), ...session('ses_b'), ...session('ses_c'),
      'GET /api/session/ses_a/message': { body: { data: [{ id: 'msg_1', type: 'assistant', sessionID: 'ses_a', time: { created: 5, completed: 6 }, content: [{ type: 'text', text: 'All done.' }], finish: 'stop' }], cursor: {} } },
    },
    steps: [
      quiet([event(1, 'session.created', { sessionID: 'ses_a', title: 'Too early' })]),
      on('diary', ['service', 'transcript'], { settle: 600 }),
      quiet([event(2, 'session.created', { sessionID: 'ses_a', title: 'About ses_a', location: { directory: '/p/project' } })], 1500),
      quiet([event(3, 'session.execution.started', { sessionID: 'ses_a' })]),
      quiet([event(4, 'session.execution.succeeded', { sessionID: 'ses_a' }), event(5, 'session.idle', { sessionID: 'ses_a' })], 1500),
      quiet([event(6, 'session.execution.started', { sessionID: 'ses_child' }), event(7, 'session.execution.succeeded', { sessionID: 'ses_child' })], 1500),
      quiet([event(8, 'permission.asked', { id: 'per_1', sessionID: 'ses_a', action: 'bash', resources: ['rm -rf /tmp/x'], metadata: { command: 'rm' } })], 1500),
      quiet([event(9, 'permission.asked', { id: 'per_2', sessionID: 'ses_a', action: 'edit', resources: ['a.txt'] }), event(10, 'permission.replied', { sessionID: 'ses_a', requestID: 'per_2', reply: 'once' })], 1500),
      quiet([event(11, 'form.created', { form: { id: 'frm_1', sessionID: 'ses_a', title: 'Which?', fields: [{ key: 'pick', type: 'string', title: 'Pick', required: true, options: [{ value: 'a', label: 'A' }, { value: 'b' }] }, { key: 'x', type: 'string', hidden: true }] } })], 1200),
      quiet([event(12, 'session.execution.failed', { sessionID: 'ses_b', error: { type: 'ProviderError', message: 'No money' } })], 1200),
      quiet([event(13, 'session.execution.started', { sessionID: 'ses_c' }), event(14, 'session.execution.interrupted', { sessionID: 'ses_c', reason: 'user' })], 1200),
      quiet([event(15, 'session.archived', { sessionID: 'ses_b' }), event(16, 'session.archived', { sessionID: 'ses_b' })], 1200),
      quiet([event(17, 'session.deleted', { sessionID: 'ses_c' })], 1200),
      call('diary', '/mode?is=broken'),
      quiet([event(18, 'session.created', { sessionID: 'ses_b' })], 1200),
      call('diary', '/mode?is=fine'),
      quiet([event(19, 'session.deleted', { sessionID: 'ses_b' })], 1200),
      put('/api/guests/diary/enabled', { enabled: false }, { settle: 500 }),
      quiet([event(20, 'session.deleted', { sessionID: 'ses_a' })], 900),
    ],
  },
  {
    id: 'services that always run',
    files: seedFiles('diary', { name: 'Diary', service: true, diary: true, keepRunning: true }),
    steps: [
      get('/api/guests/diary/service/status'),
      on('diary', ['service'], { settle: 1500 }),
      get('/api/guests/diary/service/status'),
      call('diary', '/crash', { settle: 400 }),
      get('/api/guests/diary/service/status', { settle: 7000 }),
      get('/api/guests/diary/service/status'),
      put('/api/guests/diary/enabled', { enabled: false }, { settle: 800 }),
      get('/api/guests/diary/service/status', { settle: 1500 }),
      put('/api/guests/diary/enabled', { enabled: true }, { settle: 1500 }),
      get('/api/guests/diary/service/status'),
      del('/api/guests/diary', undefined, { settle: 800 }),
      get('/api/guests/diary/service/status'),
    ],
  },
  {
    id: 'services run on a schedule',
    files: seedFiles('diary', { name: 'Diary', service: true, diary: true, schedule: [{ id: 'often', cron: '* * * * *' }, { id: 'never', cron: '0 0 31 2 *' }, { id: 'odd', cron: '1 1 1 1 1', timezone: 'Nowhere/Land' }] }),
    steps: [
      on('diary', ['service'], { settle: 300 }),
      get('/api/guests/diary/service/status', { settle: 62_000 }),
      get('/api/guests/diary/service/status'),
      put('/api/guests/diary/enabled', { enabled: false }),
    ],
  },
  {
    id: 'changed files of an extension',
    files: seedFiles('diary', { name: 'Diary', service: true, diary: true }, {}, { source: 'path', grants: ['service'] }),
    steps: [
      get('/api/guests', { exact: true }),
      call('diary', '/diary'),
      get('/api/guests/diary/service/status', { write: { 'ext/diary/service/main.mjs': diaryProgram('two') } }),
      get('/api/guests', { exact: true }),
      call('diary', '/diary'),
      get('/api/guests/diary/index.html', { write: { 'ext/diary/index.html': '<!doctype html><p>new</p>\n' } }),
      get('/api/guests', { exact: true }),
      get('/api/guests', { write: { 'ext/diary/package.json': '{ half' } }),
      get('/api/guests/diary/service/status'),
      get('/api/guests', { write: { 'ext/diary/notes.md': 'not part of the package\n' } }),
    ],
  },
  {
    id: 'a service as a notification channel',
    files: withFiles(seedFiles('diary', { name: 'Diary', service: true, diary: true, provides: ['notifications'], capabilities: [], channel: { label: 'Board', instances: { kind: 'fixed', origin: 'https://api.github.com' }, token: { header: 'authorization', scheme: 'bearer' } } }),
      { 'data/settings.json': JSON.stringify({ nativeNotificationsEnabled: true, notifyOnCompletion: true, notificationMode: 'always' }) }),
    opencode: { ...session('ses_a'), 'GET /api/session/ses_a/message': { body: { data: [{ id: 'msg_1', type: 'assistant', sessionID: 'ses_a', time: { created: 5, completed: 6 }, content: [{ type: 'text', text: 'All done.' }], finish: 'stop' }], cursor: {} } } },
    steps: [
      get('/api/notifications/channels'),
      put('/api/notifications/channels/ext-diary/account', { token: 'early' }),
      on('diary', ['service', 'network'], { settle: 400 }),
      get('/api/notifications/channels'),
      put('/api/notifications/channels/ext-diary/account', { token: '  ' }),
      put('/api/notifications/channels/ext-nope/account', { token: 'x' }),
      put('/api/notifications/channels/ext-diary/account', { token: 'board-token' }, { settle: 300 }),
      get('/api/notifications/channels'),
      get('/api/guests/diary/service/status', { events: [event(1, 'session.execution.started', { sessionID: 'ses_a' }), event(2, 'session.execution.succeeded', { sessionID: 'ses_a' })], settle: 7000 }),
      call('diary', '/mode?is=denied'),
      put('/api/notifications/channels/ext-diary/account', { token: 'refused' }, { settle: 300 }),
      call('diary', '/mode?is=odd'),
      put('/api/notifications/channels/ext-diary/account', { token: 'odd' }, { settle: 300 }),
      get('/api/notifications/channels'),
      del('/api/notifications/channels/ext-diary/account'),
      get('/api/notifications/channels'),
      del('/api/guests/diary', undefined, { settle: 400 }),
      get('/api/notifications/channels'),
    ],
  },
  {
    id: 'a service reads OpenCode',
    files: seedFiles('diary', { name: 'Diary', service: true, diary: true, provides: ['opencode'] }),
    opencode: { ...session('ses_a'), 'GET /api/session/ses_a/message': { status: 404, body: { _tag: 'SessionNotFoundError' } } },
    steps: [
      on('diary', ['service', 'opencode']),
      read('/api/project'), read('/api/session?limit=2'), read('/api/session/ses_a'), read('/api/session/ses_a/message?limit=1'), read('/api/session/active'),
      read('/api/session/ses_a/message/msg_1/part'), read('/api/credential'), read('/api/session', '&method=POST'), read('/api/config'),
      read('/api/session', '&auth=bad'), read('/api/session', '&origin=1'),
      read('/api/event', '&events=1'),
      put('/api/guests/diary/enabled', { enabled: false }),
      call('diary', '/diary'),
    ],
  },
  {
    id: 'a panel speaks with its service',
    files: seedFiles('onlysvc', { name: 'Only service', service: true, surface: true }),
    steps: [
      on('onlysvc', ['service'], { settle: 200 }),
      send('WS', '/api/guests/onlysvc/surface/ws?viewer=a', { listen: 900, say: [] }),
      send('WS', '/api/guests/onlysvc/surface/ws?viewer=a', { listen: 900, say: ['not json', { type: 'nope' }, { type: 'resize', width: 320, height: 200 }, { type: 'clipboard-read', id: 'c1' }] }),
      send('WS', '/api/guests/onlysvc/surface/ws?viewer=a', { listen: 900, say: [{ type: 'input', frameSeq: 1, events: [{ type: 'pointer', action: 'down', x: 1, y: 1, button: 'left' }] }, { type: 'clipboard-read', id: 'c2' }, { type: 'release' }] }),
    ],
  },
];

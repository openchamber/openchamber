// Project directories, per-project setup, destination registration and repository identity.
import { createHash } from 'node:crypto';
import type { Json } from '../../model.ts';
import type { Ask, Role, Scene, Step } from '../play.ts';
import type { Control } from '../opencode.ts';

const pid = (place: string) => `path_${Buffer.from(place, 'utf8').toString('base64url')}`;
const P = pid('/p/project');
const O = pid('/p/other');
const cfg = (id = P): string => `/api/projects/${id}/config`;
const shared = (id = P): string => `/api/projects/${id}/config/shared`;
const identity = (id = P): string => `/api/projects/${id}/identity`;
const dirRoute = '/api/openchamber/directory';
const sessionRoute = '/api/projects/session-directory';
const get = (path: string, more: Partial<Ask> = {}): Ask => ({ path, ...more });
const send = (method: string, path: string, body?: Json, more: Partial<Ask> = {}): Ask => ({
  method, path, ...(body === undefined ? {} : { body }), ...more,
});
const put = (path: string, body?: Json, more: Partial<Ask> = {}): Ask => send('PUT', path, body, more);
const post = (path: string, body?: Json, more: Partial<Ask> = {}): Ask => send('POST', path, body, more);
const raw = (method: string, path: string, text: string, type = 'application/json'): Ask => send(method, path, undefined, { raw: text, type });
const head = (path: string, more: Partial<Ask> = {}): Ask => send('HEAD', path, undefined, more);
const look = (file: string): Step => ({ look: file });
const restart: Step = { restart: 'stop' };
const list = <T>(length: number, make: (index: number) => T): T[] => Array.from({ length }, (_v, i) => make(i));
const odd: Json[] = [null, 7, true, '', '   ', [], {}, 'ключ 🎉', 'x'.repeat(300)];
const roles: Role[] = ['none', 'wrong cookie', 'foreign origin', 'no origin', 'device', 'hub', 'revoked'];
const scene = (id: string, steps: Step[], more: Partial<Scene> = {}): Scene => ({
  id: `project-${id}`, steps, watch: ['^projects/'], trees: ['project/.openchamber'], ...more,
});
const identityScene = (id: string, steps: Step[], more: Partial<Scene> = {}): Scene => scene(id, steps, {
  watch: ['^projects/', '^project-identities'], ...more,
});
const projectEntry = (place: string, more: Record<string, Json> = {}): Json => ({ id: pid(place), path: place, label: place.slice(3), addedAt: 1700000000000, ...more });
const settingsWith = (...places: string[]): Json => ({
  projects: places.map((place) => projectEntry(place)),
  activeProjectId: pid(places[0] ?? '/p/project'),
  lastDirectory: places[0] ?? '/p/project',
});
const setupFile = (id: string, json: Json): Json => ({ [`data/projects/${id}/setup.json`]: json });
const checkoutFile = (id: string, json: Json): Json => ({ [`data/projects/${id}.json`]: json });
const sharedFile = (json: Json): Json => ({ 'project/.openchamber/project.json': json });
const contextFile = (json: Json): Json => ({ [`data/projects/${P}/context.json`]: json });
const note = (id: string, more: Record<string, Json> = {}): Json => ({ id, body: `Note ${id}`, createdAt: 1700000000000, updatedAt: 1700000000000, source: 'manual', pinned: false, ...more });
const todo = (id: string, more: Record<string, Json> = {}): Json => ({ id, text: `Todo ${id}`, completed: false, createdAt: 1700000000000, ...more });
const context = (more: Record<string, Json> = {}): Json => ({ version: 2, notes: [], todos: [], plans: [], planSessions: {}, ...more });
const chat = (id: string, directory: string, more: Record<string, Json> = {}): Control => ({
  do: 'chat',
  chat: { id, title: 'Scene', directory, agent: 'build', model: { providerID: 'stub', id: 'alpha' }, time: { created: 1700000000000, updated: 1700000000000 }, ...more },
});
const adopt = (sessionId: string, directory: string, more: Partial<Ask> = {}): Ask => post(sessionRoute, { sessionId, directory }, more);
const S1 = 'ses_scene0001';
const S2 = 'ses_scene0002';
const S3 = 'ses_scene0003';
const S4 = 'ses_scene0004';
const S5 = 'ses_scene0005';
const S6 = 'ses_scene0006';
const blobSha = (text: string) => createHash('sha1').update(`blob ${Buffer.byteLength(text)}\0${text}`).digest('hex');

const action = (id: string, name: string, command: string, more: Record<string, Json> = {}): Json => ({ id, name, command, ...more });
const sharedSample = {
  version: 1,
  setupWorktree: ['bun install', ''],
  setupWorktreeWait: true,
  teardownWorktree: ['docker compose down', ' '],
  projectActions: [
    action('dev', 'Dev', 'bun run dev'),
    action('test', 'Test', 'bun test', { icon: ' rocket ', runIn: 'parent', platforms: ['linux', 'Linux', 'plan9', 7] }),
    action('lint', 'Lint', 'bun lint', { autoOpenUrl: true, openUrl: ' http://localhost:1 ', desktopOpenSshForward: ' -L 1:2 ' }),
  ],
  draftStarters: [{ type: 'skill', name: ' triage ' }, { type: 'command', name: 'explore' }, { type: 'command', name: 'explore' }],
  plansDir: './docs//plans/',
  magicPrompts: { 'a.visible': 'A' },
  futureKey: [1],
};
const actionFields = [
  ['setupWorktree', ['x', null, 7, {}]],
  ['setupWorktreeWait', ['true', 1, null, [], {}]],
  ['teardownWorktree', ['x', null, 7, {}]],
  ['createWorktreeCommand', [1, null, [], {}]],
  ['projectActions', ['x', null, 7, {}]],
  ['draftStarters', ['x', null, 7, {}]],
  ['hiddenSharedActionIds', ['x', null, 7, {}]],
  ['setupWorktreeMode', ['merge', null, true, 7]],
  ['notesTodosInRepository', ['true', 1, null, [], {}]],
  ['projectPath', [null, 7, true, [], {}]],
] as const;

const bodyFrames = (method: string, path: string): Ask[] => [
  raw(method, path, '[]'), raw(method, path, 'null'), raw(method, path, '"x"'), raw(method, path, '7'),
  raw(method, path, '{"a"'), raw(method, path, '{'), raw(method, path, ''), raw(method, path, '{}', 'text/plain'),
  raw(method, path, '{}', 'application/json; charset=utf-8'), send(method, path),
];
const files = (parts: (Json | undefined)[]): Record<string, Json> => Object.assign({}, ...parts) as Record<string, Json>;

const huge = 'x'.repeat(52_500_000);
const longId = pid('/p/' + 's'.repeat(160));
const longerId = pid('/p/' + 'q'.repeat(220));
const longHashFile = `data/projects/path_sha256_${createHash('sha256').update(longId).digest('hex')}.json`;
const worktreeFiles = {
  'project/sub/keep.txt': 'x',
  'project/.git/worktrees/worktree/commondir': '../..',
  'project/.git/worktrees/worktree/gitdir': '../../../../worktree/.git',
  'worktree/.git': 'gitdir: ../project/.git/worktrees/worktree\n',
  'worktree/opencode.json': {},
  'worktree/sub/keep.txt': 'x',
};

export const scenes: Scene[] = [
  scene('config-empty', [
    get(cfg()), get(cfg(O)), get(cfg('missing-project')), get(cfg('not-a-path')),
    get(`${cfg()}/`), get(`${cfg()}?x=1&force=true`), head(cfg()),
    get('/api/projects//config'), get(cfg('%20')), get(cfg('a%2Fb')), get(cfg('a$b')), get(cfg('%D0%BA')),
    { method: 'POST', path: cfg(), body: {} }, { method: 'DELETE', path: cfg() }, { method: 'PATCH', path: cfg(), body: {} },
    post(shared(), {}), get(shared()), { method: 'PATCH', path: shared(), body: {} }, { method: 'DELETE', path: shared() },
  ]),
  scene('config-ids', [
    ...['%20', '%20%20', 'a%2Fb', '%D0%BA', 'bad$id', 'a..b', 'x'.repeat(300)].flatMap((id) => [
      get(cfg(id)), put(cfg(id), { setupWorktree: ['x'] }),
    ]),
    ...['missing-project', 'not-a-path'].flatMap((id) => [
      get(cfg(id)), put(cfg(id), { setupWorktree: ['from ' + id] }), get(cfg(id)),
    ]),
    put(cfg(), {}), put(cfg(), { unknown: true }), get(cfg()),
    ...bodyFrames('PUT', cfg()),
  ]),
  scene('config-personal-ok', [
    put(cfg(), {
      setupWorktree: [' bun install ', '', 'налаштувати 🎉', 42, 'x'.repeat(4000), 'y'.repeat(4001)],
      setupWorktreeWait: true,
      teardownWorktree: [' docker compose down ', '   '],
      createWorktreeCommand: '  git parhel add "$WORKTREE_PATH"  ',
      projectActions: [
        action('dev', 'Dev', 'bun run dev', { icon: ' rocket ', platforms: ['macos', 'MacOS', 'linux', 'plan9', 7], autoOpenUrl: true, openUrl: ' http://localhost:3000 ', desktopOpenSshForward: '  -L 1:2  ', runIn: 'parent' }),
        action('dev', 'Dup', 'x'), action('', 'No', 'x'), action('b', '  ', 'x'), action('c', 'C', '   '), 'text', null,
      ],
      projectActionsPrimaryId: 'dev',
      draftStarters: [{ type: 'skill', name: ' triage ' }, { type: 'skill', name: 'triage' }, { type: 'command', name: 'explore' }, { type: 'agent', name: 'nope' }, null],
      hiddenSharedActionIds: [' lint ', 'dev', '', 'dev', 7],
      setupWorktreeMode: 'replace',
      sharedTrustHash: null,
      notesTodosInRepository: false,
      projectPath: '  /p/project  ',
      unknownKey: 'ignored',
    }),
    get(cfg()), look(`data/projects/${P}/setup.json`),
    put(cfg(), { setupWorktreeMode: 'append', projectActionsPrimaryId: null, createWorktreeCommand: '   ', projectPath: '   ', notesTodosInRepository: false }),
    get(cfg()), look(`data/projects/${P}/setup.json`),
    restart, get(cfg()), look(`data/projects/${P}/setup.json`),
  ]),
  scene('config-personal-primary', [
    put(cfg(), { projectActions: [action('dev', 'Dev', 'x'), action('lint', 'Lint', 'y')], projectActionsPrimaryId: 'dev' }),
    get(cfg()),
    put(cfg(), { projectActions: [action('lint', 'Lint', 'y'), action('test', 'Test', 'z')] }), get(cfg()),
    put(cfg(), { projectActionsPrimaryId: '  lint  ' }), get(cfg()),
    put(cfg(), { projectActionsPrimaryId: 'missing' }), get(cfg()),
    put(cfg(), { projectActionsPrimaryId: '' }), get(cfg()),
    put(cfg(), { projectActions: [], projectActionsPrimaryId: null }), get(cfg()),
  ]),
  scene('config-personal-wrong-a', [
    ...actionFields.slice(0, 5).flatMap(([key, values]) => values.map((value) => put(cfg(), { [key]: value }))),
    ...['sharedTrustHash', 'projectActionsPrimaryId'].flatMap((key) => [false, 7, null, [], {}].map((value) => put(cfg(), { [key]: value }))),
    ...['', '   '].map((value) => put(cfg(), { sharedTrustHash: value })),
  ]),
  scene('config-personal-wrong-b', [
    ...actionFields.slice(5).flatMap(([key, values]) => values.map((value) => put(cfg(), { [key]: value }))),
    get(cfg()),
  ]),
  scene('config-personal-values', [
    put(cfg(), { setupWorktree: ['', '   ', null, 42, '  build  ', 'створити 🚀'] }),
    get(cfg()),
    put(cfg(), { setupWorktreeWait: false, teardownWorktree: [] }),
    put(cfg(), { setupWorktree: [], teardownWorktree: ['  down  ', '', 5, 'прибрати'] }),
    put(cfg(), { createWorktreeCommand: 'створити "шлях" 🚀' }), get(cfg()),
    put(cfg(), { createWorktreeCommand: '   ' }), get(cfg()),
    put(cfg(), { projectActions: [action(' дії ', ' Назва ', ' команда ', { icon: '  ', autoOpenUrl: 'yes', openUrl: '   ', desktopOpenSshForward: '   ', runIn: 'worktree', platforms: ['windows', 'Windows', 'macos', 'nope'] })], projectActionsPrimaryId: '  дії ' }),
    get(cfg()),
    put(cfg(), { draftStarters: [{ type: 'command', name: ' запуск ' }, { type: 'skill', name: '  ' }, { type: 'skill', name: 'навичка 🎉' }, { type: 'agent', name: 'x' }, 7], hiddenSharedActionIds: [' приховати ', '', 'a', 'a', 7, null], projectPath: '/p/інше' }),
    get(cfg()),
    put(cfg(), { hiddenSharedActionIds: [], draftStarters: [], projectPath: '' }), get(cfg()),
  ]),
  scene('config-personal-limits', [
    put(cfg(), { setupWorktree: list(50, (i) => ` cmd-${i} `) }), get(cfg()),
    put(cfg(), { setupWorktree: list(51, (i) => `cmd-${i}`) }), get(cfg()),
    put(cfg(), { teardownWorktree: list(51, (i) => `down-${i}`) }), get(cfg()),
    put(cfg(), {
      createWorktreeCommand: 'c'.repeat(4001),
      projectActions: [
        action('long', 'n'.repeat(81), 'd'.repeat(4001), { openUrl: 'u'.repeat(2001), desktopOpenSshForward: 's'.repeat(301) }),
        action('short', 'n'.repeat(80), 'd'.repeat(4000), { openUrl: 'u'.repeat(2000), desktopOpenSshForward: 's'.repeat(300) }),
      ],
      draftStarters: [{ type: 'skill', name: 's'.repeat(300) }],
      hiddenSharedActionIds: ['h'.repeat(300)],
    }),
    get(cfg()),
  ]),
  scene('config-notes-on', [
    get(cfg()),
    put(cfg(), { notesTodosInRepository: true }),
    get(cfg()), look(`data/projects/${P}.json`),
    put(cfg(), { setupWorktree: ['cmd'] }), get(cfg()),
    put(cfg(), { notesTodosInRepository: true }), get(cfg()),
    restart, get(cfg()),
    put(cfg(), { notesTodosInRepository: false }), get(cfg()),
  ], { files: { ...contextFile(context({ notes: [note('n1', { updatedAt: 1700000005000 })], todos: [todo('t1')] })) } }),
  scene('config-notes-existing', [
    get(cfg()), put(cfg(), { notesTodosInRepository: true }), get(cfg()),
    put(cfg(), { notesTodosInRepository: false }), get(cfg()),
    put(cfg(), { notesTodosInRepository: false }), get(cfg()),
  ], { files: files([contextFile(context({ notes: [note('n1', { body: 'Local old', updatedAt: 1700000000000 }), note('n2')], todos: [todo('t1')] })),
    { 'project/.openchamber/notes-todos.json': { version: 1, notes: [note('n1', { body: 'Team new', updatedAt: 1700000009000 }), note('r2')], todos: [todo('t2')] } }]) }),
  scene('config-notes-broken', [
    get(cfg()),
    { file: '../project/.openchamber/notes-todos.json', text: '{broken' }, put(cfg(), { notesTodosInRepository: true }), get(cfg()),
    { file: '../project/.openchamber/notes-todos.json', json: { version: 1, notes: 'bad' } }, put(cfg(), { notesTodosInRepository: true }), get(cfg()),
    { file: '../project/.openchamber/notes-todos.json', json: { version: 1, notes: [], todos: [] } }, put(cfg(), { notesTodosInRepository: true }), get(cfg()),
  ], { files: { ...contextFile(context({ notes: [note('n1')], todos: [todo('t1')] })) } }),
  scene('config-notes-off-broken', [
    get(cfg()), put(cfg(), { notesTodosInRepository: false }), get(cfg()),
  ], { files: files([contextFile(context({ notes: [note('n1')], todos: [todo('t1')] })), { 'project/.openchamber/notes-todos.json': '{broken' },
    checkoutFile(P, { version: 1, notesTodosInRepository: true }), setupFile(P, { 'setup-worktree': ['old'] })]) }),
  scene('config-notes-checkout-flag', [
    get(cfg()), put(cfg(), { setupWorktree: ['new'] }), get(cfg()), look(`data/projects/${P}.json`),
    put(cfg(), { notesTodosInRepository: false }), get(cfg()),
  ], { files: files([contextFile(context({ notes: [note('n1')] })), checkoutFile(P, { version: 1, notesTodosInRepository: true, scheduledTasks: [], futureKey: 1 })]) }),
  scene('config-notes-unknown-project', [
    get(cfg('alias')),
    put(cfg('alias'), { notesTodosInRepository: true }), get(cfg('alias')), look('data/projects/alias/setup.json'),
    put(cfg('alias'), { projectPath: '/p/project', setupWorktree: ['mine'] }),
    put(cfg('alias'), { notesTodosInRepository: true }), get(cfg('alias')),
    put(cfg('alias'), { notesTodosInRepository: false }), get(cfg('alias')),
  ]),
  scene('config-shared-read', [
    { ...get(cfg()), keep: { hash: 'trust.hash' } },
    put(cfg(), { sharedTrustHash: '{{hash}}' }), get(cfg()),
    put(cfg(), { sharedTrustHash: null }), get(cfg()),
    put(cfg(), { setupWorktreeMode: 'replace' }), get(cfg()),
    get(cfg(O)),
  ], { files: files([{ 'project/.openchamber/project.json': sharedSample },
    setupFile(P, {
      'setup-worktree': ['cp .env.example .env'], 'setup-worktree-wait': false, setupWorktreeMode: 'append',
      teardownWorktree: ['rm -f .dev.pid'],
      projectActions: [action('test', 'My test', 'bun test --watch'), action('mine', 'Mine', 'x')],
      projectActionsPrimaryId: 'test', hiddenSharedActionIds: ['lint'],
      draftStarters: [{ type: 'command', name: 'explore' }, { type: 'skill', name: 'mine' }],
      sharedTrust: { hash: 'sha256:stale', trustedAt: 5 },
    })]) }),
  scene('config-shared-invalid-a', [
    get(cfg()),
    put(shared(), { setupWorktree: ['x'], projectActions: [action('new', 'New', 'y')] }), get(cfg()),
    { file: '../project/.openchamber/project.json', text: '{ broken' }, get(cfg()),
    put(shared(), { teardownWorktree: ['down'], plansDir: 'docs/plans' }), get(cfg()),
    { file: '../project/.openchamber/project.json', json: [] }, get(cfg()),
    put(shared(), { plansDir: null, teardownWorktree: [] }),
    { file: '../project/.openchamber/project.json', json: { version: 2, setupWorktree: ['old'], magicPrompts: { x: 1 } } }, get(cfg()),
    put(shared(), {}), get(cfg()),
  ], { files: files([{ 'project/.openchamber/project.json': { version: 1, setupWorktree: ['old'], magicPrompts: { a: 'A' }, futureKey: [1] } }]) }),
  scene('config-shared-invalid-b', [
    { file: '../project/.openchamber/project.json', json: { version: 1, setupWorktree: 'oops', magicPrompts: { a: 'A' }, futureKey: [1] } }, get(cfg()),
    put(shared(), { setupWorktree: ['x'] }), get(cfg()),
    { file: '../project/.openchamber/project.json', json: { version: 1, setupWorktreeWait: 'yes' } }, get(cfg()),
    put(shared(), { setupWorktreeWait: true }), get(cfg()),
    { file: '../project/.openchamber/project.json', json: { version: 1, teardownWorktree: 'down' } }, get(cfg()),
    { file: '../project/.openchamber/project.json', json: { version: 1, projectActions: {} } }, get(cfg()),
    { file: '../project/.openchamber/project.json', json: { version: 1, draftStarters: 'x' } }, get(cfg()),
    { file: '../project/.openchamber/project.json', json: { version: 1, plansDir: '/etc' } }, get(cfg()),
    { file: '../project/.openchamber/project.json', json: { version: 1, plansDir: '../up' } }, get(cfg()),
    put(shared(), { setupWorktree: ['x'] }), get(cfg()),
    { file: '../project/.openchamber/project.json', json: { version: 1, setupWorktree: ['ok', ''], futureKey: 7 } }, get(cfg()),
    put(shared(), { setupWorktree: [], projectActions: [], draftStarters: [], plansDir: null }), get(cfg()),
  ]),
  scene('config-shared-write', [
    put(shared(), {
      setupWorktree: [' bun install ', ''], setupWorktreeWait: true, teardownWorktree: [' docker compose down '],
      projectActions: [action('dev', 'Dev', 'bun run dev'), action('long', 'L'.repeat(81), 'c'.repeat(4001), { icon: '', openUrl: 'u'.repeat(2001), desktopOpenSshForward: 's'.repeat(301), runIn: 'parent', platforms: ['linux', 'bad'] })],
      draftStarters: [{ type: 'skill', name: ' triage ' }, { type: 'command', name: 'explore' }],
      plansDir: 'docs\\plans', unknown: true,
    }),
    get(cfg()), look('project/.openchamber/project.json'),
    put(shared(), { plansDir: './other/plans', projectActions: [] }), get(cfg()),
    put(shared(), { magicPrompts: { a: 'A' } }), get(cfg()),
    put(shared(), { setupWorktree: [], setupWorktreeWait: null, teardownWorktree: [], draftStarters: [], plansDir: null }),
    get(cfg()), look('project/.openchamber/project.json'),
    restart, get(cfg()),
  ]),
  scene('config-shared-foreign', [
    get(cfg()),
    put(shared(), { setupWorktree: [] }), get(cfg()), look('project/.openchamber/project.json'),
    put(shared(), { setupWorktree: ['x'], projectActions: [action('a', 'A', 'run')], plansDir: 'plans' }), get(cfg()),
    put(shared(), { draftStarters: [{ type: 'skill', name: 's' }], futureKey: 'ignored' }), get(cfg()),
    put(shared(), { setupWorktree: [], projectActions: [], draftStarters: [], plansDir: null }), get(cfg()), look('project/.openchamber/project.json'),
  ], { files: files([{ 'project/.openchamber/project.json': { version: 1, setupWorktree: ['bun install'], magicPrompts: { 'plan.todo.instructions': '' }, futureKey: [1] } }]) }),
  scene('config-shared-empty-with-notes', [
    put(shared(), { setupWorktree: ['x'] }), get(cfg()),
    put(shared(), { setupWorktree: [] }), get(cfg()),
  ], { files: { 'project/.openchamber/notes-todos.json': { version: 1, notes: [note('n1')], todos: [] } } }),
  scene('config-shared-errors', [
    ...['setupWorktree', 'setupWorktreeWait', 'teardownWorktree', 'projectActions', 'draftStarters'].flatMap((key) => [7, null, 'x', true, []].filter((value) => !(key === 'setupWorktreeWait' && value === null) && !(key === 'setupWorktree' && Array.isArray(value)) && !(key === 'teardownWorktree' && Array.isArray(value)) && !(key === 'projectActions' && Array.isArray(value)) && !(key === 'draftStarters' && Array.isArray(value))).map((value) => put(shared(), { [key]: value }))),
    put(shared(), { setupWorktreeWait: null, plansDir: null }),
    ...['/etc', 'C:/plans', '..', '../sibling', 'docs/../../x', '', '   ', 7, true, [], {}].map((plansDir) => put(shared(), { plansDir })),
    put(shared(), { plansDir: './docs//plans/' }), get(cfg()),
    put(shared(), { plansDir: 'docs\\more' }), get(cfg()),
    put(shared(), { setupWorktree: ['ok', '', ' ', 42, 'x'.repeat(4001)], draftStarters: [{ type: 'skill', name: ' s ' }, { type: 'bad', name: 'x' }], projectActions: [action('a', 'A', 'x', { icon: null }), action('a', 'Dup', 'y'), null, 7] }),
    get(cfg()),
  ]),
  scene('config-shared-checkout', [
    put(shared('missing'), { setupWorktree: ['x'] }),
    put(shared(pid('/p/missing')), { setupWorktree: ['x'] }),
    put(shared(pid('/p/project/opencode.json')), { setupWorktree: ['x'] }),
    put(cfg('alias'), { projectPath: '/p/project', setupWorktree: ['mine'] }),
    put(shared('alias'), { setupWorktree: ['shared'] }), get(cfg('alias')),
    put(shared('alias'), { setupWorktree: [] }), get(cfg('alias')),
    put(shared(P), { setupWorktree: ['from P'] }), get(cfg()),
  ]),
  scene('config-shared-unreadable-file', [
    get(cfg()), put(shared(), { setupWorktree: ['x'] }), get(cfg()),
  ], { files: { 'project/.openchamber/project.json/child.txt': 'x' } }),
  scene('config-shared-trust', [
    { ...get(cfg()), keep: { hash: 'trust.hash' } },
    put(cfg(), { sharedTrustHash: '{{hash}}' }), get(cfg()),
    put(shared(), { projectActions: [action('z', 'Renamed', 'last'), action('a', 'Renamed', 'first', { icon: 'x' })] }),
    get(cfg()),
    put(shared(), { teardownWorktree: ['down'], setupWorktreeWait: false }), get(cfg()),
    { file: '../project/.openchamber/project.json', json: { version: 1, setupWorktree: ['changed'], projectActions: [action('a', 'A', 'first')] } },
    get(cfg()),
    put(cfg(), { sharedTrustHash: 'sha256:wrong' }), get(cfg()),
    put(cfg(), { sharedTrustHash: null }), get(cfg()),
    put(shared(), { setupWorktree: [], projectActions: [], teardownWorktree: [], draftStarters: [{ type: 'skill', name: 's' }], plansDir: 'docs' }),
    get(cfg()),
  ], { files: files([{ 'project/.openchamber/project.json': { version: 1, setupWorktree: ['bun install'], projectActions: [action('a', 'A', 'first'), action('z', 'Z', 'last', { icon: 'i' })] } },
    setupFile(P, { sharedTrust: { hash: 'sha256:stale', trustedAt: 5 } })]) }),
  scene('config-legacy', [
    get(cfg('legacy-id')),
    put(cfg('legacy-id'), { setupWorktree: ['new'] }),
    get(cfg('legacy-id')), look('data/projects/legacy-id.json'), look('data/projects/legacy-id/setup.json'),
    put(cfg('legacy-id'), { notesTodosInRepository: false }), get(cfg('legacy-id')),
  ], { files: files([checkoutFile('legacy-id', {
    version: 1,
    scheduledTasks: [{ id: 'task-legacy', name: 'Nightly', enabled: true, schedule: { kind: 'daily', time: '09:00', timezone: 'UTC' }, execution: { prompt: 'run', providerID: 'stub', modelID: 'alpha' } }],
    futureKey: { from: 'newer build' },
    'setup-worktree': ['old'], 'setup-worktree-wait': true, setupWorktreeMode: 'replace', teardownWorktree: ['down'],
    createWorktreeCommand: 'old command', projectActions: [action('dev', 'Dev', 'x')], projectActionsPrimaryId: 'dev',
    draftStarters: [{ type: 'skill', name: 's' }], hiddenSharedActionIds: ['lint'], sharedTrust: { hash: 'sha256:legacy', trustedAt: 5 },
    projectPath: '/p/project', notesTodosInRepository: true,
  }), { 'data/projects/legacy-id/context.json': context({ notes: [note('n1')] }) }]) }),
  scene('config-legacy-path', [
    get(cfg()), put(cfg(), { setupWorktree: ['mine'] }), get(cfg()), look(`data/projects/${P}.json`), look(`data/projects/${P}/setup.json`),
  ], { files: files([{ 'project/.openchamber/project.json': { version: 1, setupWorktree: ['shared'] } }, checkoutFile(P, {
    version: 1, scheduledTasks: [{ id: 'task-1', name: 'Keep', enabled: false, schedule: { kind: 'daily', time: '08:00', timezone: 'UTC' }, execution: { prompt: 'p', providerID: 'stub', modelID: 'alpha' }, state: { createdAt: 1700000000000, updatedAt: 1700000000000, lastStatus: 'idle' } }],
    futureKey: 'keep', 'setup-worktree': ['legacy'], 'setup-worktree-wait': false, projectActions: [action('old', 'Old', 'cmd')], createWorktreeCommand: 'old',
  })]) }),
  scene('config-long-id', [
    get(cfg(longId)), put(cfg(longId), { setupWorktree: ['from long'] }), get(cfg(longId)), look(`data/projects/path_sha256_${createHash('sha256').update(longId).digest('hex')}.json`),
    get(cfg(longerId)), put(cfg(longerId), { setupWorktree: ['very long'] }), get(cfg(longerId)),
    put(shared(longerId), { setupWorktree: ['x'] }),
  ], { files: files([checkoutFile(longId, { version: 1, scheduledTasks: [], futureKey: 'keep', 'setup-worktree': ['old'] })]) }),
  scene('config-broken-setup', [
    get(cfg()), put(cfg(), {}), put(cfg(), { setupWorktree: ['x'] }), put(shared(), { setupWorktree: ['y'] }),
  ], { files: setupFile(P, '{broken') }),
  scene('config-broken-checkout', [
    get(cfg()), put(cfg(), { setupWorktree: ['x'] }), put(shared(), { setupWorktree: ['y'] }),
  ], { files: { [`data/projects/${P}.json`]: '{broken' } }),
  scene('config-hand-edited', [
    get(cfg()),
    put(cfg(), { setupWorktreeWait: false }), get(cfg()), look(`data/projects/${P}/setup.json`),
    put(shared(), { setupWorktree: ['shared'] }), get(cfg()),
  ], { files: files([setupFile(P, {
    'setup-worktree': [' ok ', '', 42, 'x'.repeat(4001)], 'setup-worktree-wait': 'yes', setupWorktreeMode: 'weird', teardownWorktree: 'bad',
    createWorktreeCommand: 5, projectActions: [action('a', 'A', 'x'), action('a', 'Dup', 'y'), action('', 'No', 'z'), null],
    projectActionsPrimaryId: 'missing', draftStarters: [{ type: 'skill', name: 's' }, { type: 'skill', name: 's' }, { type: 'bad', name: 'x' }],
    hiddenSharedActionIds: ['a', '', 'a', 7], sharedTrust: { hash: '  sha256:abc ', trustedAt: 'bad' },
    notesTodosInRepository: true, unknown: 'kept?', extra: { a: 1 },
  }), { 'project/.openchamber/project.json': { version: 1, setupWorktree: ['shared'] } }]) }),
  scene('config-frames', [
    ...bodyFrames('PUT', cfg()), ...bodyFrames('PUT', shared()),
    put(`${cfg()}/`, { setupWorktree: ['trail'] }), get(cfg()),
    put(`${cfg()}?x=1`, { setupWorktree: ['query'] }),
    put(`${shared()}/`, { setupWorktree: ['shared-trail'] }),
    put(`${shared()}?x=1`, { setupWorktree: ['shared-query'] }), get(cfg()),
    get(cfg(), { method: 'OPTIONS' }), get(shared()),
  ]),
  scene('config-callers', roles.flatMap((as): Step[] => [
    get(cfg(), { as }), put(cfg(), { setupWorktree: [`by ${as}`] }, { as }), put(shared(), { setupWorktree: [`shared ${as}`] }, { as }),
  ])),
  scene('directory-existing', [
    post(dirRoute, { path: '/p/project' }),
    post(dirRoute, { path: ' /p/other ' }),
    post(dirRoute, { path: '/p/project/' }),
    post(dirRoute, { path: '/p/project', create: true }),
    post(dirRoute, { path: '.' }),
    post(dirRoute, { path: '../other' }),
    post(dirRoute, { path: '~' }),
    post(dirRoute, { path: '~/fresh-home', create: true }),
    post(dirRoute, { path: '~/fresh-home' }),
    restart, post(dirRoute, { path: '~/fresh-home' }),
    look('data/settings.json'),
  ]),
  scene('directory-errors', [
    ...[[], null, '"x"', 7, {}, { path: '' }, { path: '   ' }, { path: 42 }, { path: null }, { path: [] }, { path: {} }].map((body) => post(dirRoute, body as Json)),
    post(dirRoute, { path: '/p/no-such-folder' }), post(dirRoute, { path: '/p/no-such-folder', create: false }),
    ...['true', 1, null, {}, []].map((create) => post(dirRoute, { path: '/p/no-such-folder', create: create as Json })),
    post(dirRoute, { path: '/p/project/opencode.json' }),
    post(dirRoute, { path: '/p/project/opencode.json/child' }),
    post(dirRoute, { path: '/proc/1/fd/x' }), post(dirRoute, { path: '/proc/1/fd/x', create: true }),
    post(dirRoute, { path: '/nodes/abc' }), post(dirRoute, { path: '/nodes/abc', create: true }),
    post(dirRoute, { path: 'relative-missing', create: true }),
    post(`${dirRoute}/`, { path: '/p/project', extra: 1 }), post(`${dirRoute}?x=1`, { path: '/p/project' }),
    get(dirRoute), put(dirRoute, { path: '/p/project' }), { method: 'PATCH', path: dirRoute, body: {} }, { method: 'DELETE', path: dirRoute },
  ]),
  scene('directory-callers', roles.map((as): Step => post(dirRoute, { path: '/p/project' }, { as }))),
  scene('directory-start-settings', [look('data/settings.json'), post(dirRoute, { path: '/p/project' }), look('data/settings.json')]),
  scene('directory-custom-start', [look('data/settings.json')], { settings: { projects: [projectEntry('/p/other', { id: 'custom-id', label: 'Mine' }), { id: 'bad' }] } }),
  scene('directory-custom-settings', [
    post(dirRoute, { path: '/p/other' }), post(dirRoute, { path: '/p/project' }), look('data/settings.json'),
  ], { settings: { projects: [projectEntry('/p/other', { id: 'custom-id', label: 'Mine' }), { id: 'bad' }] } }),
  scene('session-known', [
    adopt(S1, '/p/project'), adopt(S1, '/p/project'),
    adopt(S2, '/p/project/sub'), adopt(S2, '/p/project/sub/'),
    adopt(S3, '/p/other'), adopt(S3, '../other'),
    adopt(S4, '~'),
    adopt(S1, '/p/unknown'), adopt(S1, '/p/project/opencode.json'), adopt(S1, '/spaces/abc'), adopt(S1, '//spaces//x'), adopt(S1, '/spacesx'),
    adopt(S1, '/proc/1/fd/x'), adopt(S1, '/nodes/abc'),
    adopt('ses_missing01', '/p/project'), adopt(S1, '/p/other'), adopt(S6, '/p/project'),
    look('data/settings.json'),
  ], {
    files: { ...contextFile(context()), 'project/sub/keep.txt': 'x' },
    chats: [chat(S1, '/p/project'), chat(S2, '/p/project/sub'), chat(S3, '/p/other'), chat(S4, '/p/home'), chat(S6, '/p/gone')],
  }),
  scene('session-new', [
    adopt(S1, '/p/fresh'), look('data/settings.json'), look('data/project-identities.json'),
    adopt(S1, '/p/fresh'),
    adopt(S2, '/p/fresh/inner'),
    restart, adopt(S1, '/p/fresh'), look('data/settings.json'),
  ], {
    files: { 'fresh/keep.txt': 'x', 'fresh/inner/keep.txt': 'y' },
    chats: [chat(S1, '/p/fresh'), chat(S2, '/p/fresh/inner')],
  }),
  scene('session-worktree', [
    adopt(S1, '/p/worktree'), adopt(S1, '/p/worktree'),
    adopt(S2, '/p/worktree/sub'),
    adopt(S1, '/p/worktree/missing'),
    look('data/settings.json'),
  ], {
    repo: [],
    files: worktreeFiles,
    chats: [chat(S1, '/p/worktree'), chat(S2, '/p/worktree/sub')],
  }),
  scene('session-worktree-new', [
    adopt(S1, '/p/worktree'), look('data/settings.json'), look('data/project-identities.json'),
  ], {
    repo: [],
    files: worktreeFiles,
    settings: settingsWith('/p/other'),
    chats: [chat(S1, '/p/worktree')],
  }),
  scene('session-symlink-move', [
    adopt(S1, '/p/other'), adopt(S1, '/p/other'), look('data/settings.json'),
  ], {
    files: { 'project/link-target-other.txt': '../other' },
    repo: [
      ['hash-object', '-w', 'link-target-other.txt'],
      ['update-index', '--add', '--cacheinfo', `120000,${blobSha('../other')},link-other`],
      ['checkout-index', '-f', '--', 'link-other'],
    ],
    chats: [chat(S1, '/p/project/link-other')],
  }),
  scene('session-untrusted', [
    adopt(S1, '/p/shared'), adopt(S2, '/p/shared'), adopt(S4, '/p/shared/sub'),
    adopt(S5, '/p/broken'), post(dirRoute, { path: '/p/project/link-shared' }), look('data/settings.json'),
  ], {
    files: {
      'shared/opencode.json': { plugin: ['./plugin.js'] }, 'shared/plugin.js': 'export default {};', 'shared/sub/keep.txt': 'x',
      'broken/opencode.json': '{ broken', 'project/link-target.txt': '../shared',
    },
    repo: [
      ['hash-object', '-w', 'link-target.txt'],
      ['update-index', '--add', '--cacheinfo', `120000,${blobSha('../shared')},link-shared`],
      ['checkout-index', '-f', '--', 'link-shared'],
    ],
    chats: [chat(S1, '/p/shared'), chat(S2, '/p/project/link-shared'), chat(S4, '/p/shared/sub'), chat(S5, '/p/broken')],
  }),
  scene('session-callers-frames', [
    ...roles.map((as): Step => adopt(S1, '/p/project', { as })),
    ...[[], null, '"x"', 7, {}, { sessionId: '' }, { sessionId: '   ' }, { sessionId: 7, directory: '/p/project' },
      { sessionId: S1, directory: '' }, { sessionId: S1, directory: '   ' }, { sessionId: S1, directory: 7 },
      { sessionId: S1, directory: null }, { sessionId: S1, directory: ['/p/project'] }].map((body) => post(sessionRoute, body as Json)),
    raw('POST', sessionRoute, '[]'), raw('POST', sessionRoute, 'null'), raw('POST', sessionRoute, '{"a"'), raw('POST', sessionRoute, '{"sessionId":"x"'),
    send('POST', sessionRoute), raw('POST', sessionRoute, '{}', 'text/plain'), raw('POST', sessionRoute, '', 'application/json'),
    adopt(S1, ' /p/project ', { path: `${sessionRoute}/?x=1` }),
    { ...post(sessionRoute, { sessionId: S1, directory: '/p/project', extra: true }), path: `${sessionRoute}/?x=1` },
    get(sessionRoute), put(sessionRoute, { sessionId: S1, directory: '/p/project' }), { method: 'PATCH', path: sessionRoute, body: {} }, { method: 'DELETE', path: sessionRoute },
  ], { chats: [chat(S1, '/p/project')] }),
  identityScene('identity-path', [
    get(identity()), get(identity(O)), get(identity('missing-project')),
    ...['%20', 'a%2Fb', '%D0%BA', 'x'.repeat(300), 'a..b', 'path_'].map((id) => get(identity(id))),
    get(`${identity()}/`), get(`${identity()}?x=1`), head(identity()), look('data/project-identities.json'),
    { method: 'POST', path: identity(), body: {} }, put(identity(), {}), { method: 'DELETE', path: identity() }, { method: 'PATCH', path: identity(), body: {} },
    restart, get(identity()), look('data/project-identities.json'),
  ]),
  identityScene('identity-with-remote', [
    get(identity()), get(identity(pid('/p/project/sub'))), get(identity(O)), get(identity('missing-project')),
    look('data/project-identities.json'), restart, get(identity()), look('data/project-identities.json'),
  ], {
    settings: settingsWith('/p/project', '/p/project/sub', '/p/other'),
    files: { 'project/sub/keep.txt': 'x' },
    repo: [
      ['remote', 'add', 'origin', 'https://github.com/Example/Repo.git'],
      ['remote', 'add', 'upstream', 'git@github.com:team/Repo.git'],
      ['-C', '../other', 'init', '-q'], ['-C', '../other', 'remote', 'add', 'origin', '/p/project'],
    ],
  }),
  identityScene('identity-two-checkouts', [
    get(identity()), get(identity(O)), look('data/project-identities.json'),
    get(cfg()), get(cfg(O)),
  ], {
    files: { ...setupFile(P, { 'setup-worktree': ['adopted'] }), ...setupFile(O, { 'setup-worktree': ['other'] }) },
    repo: [
      ['remote', 'add', 'origin', 'https://github.com/example/shared.git'],
      ['-C', '../other', 'init', '-q'], ['-C', '../other', 'remote', 'add', 'origin', 'git@github.com:Example/Shared.git'],
    ],
  }),
  identityScene('identity-registry-stale', [
    get(identity()), get(identity(O)), look('data/project-identities.json'),
  ], {
    files: {
      'data/project-identities.json': {
        version: 1,
        projects: {
          [P]: { identity: { kind: 'git', id: `git_${'0'.repeat(32)}`, remote: { name: 'origin', url: 'github.com/stale/repo' }, subpath: '' }, gitConfig: null, resolvedAt: 1700000000000 },
          [O]: { identity: { kind: 'git', id: 'nothex' } },
          'unknown-project': { identity: { kind: 'path', id: 'unknown-project' }, gitConfig: null, resolvedAt: 1700000000000 },
        },
      },
    },
  }),
  identityScene('identity-registry-damaged', [
    get(identity()), { restart: 'stop', before: [{ file: 'project-identities.json', text: '{ broken' }] }, get(identity()),
  ]),
  identityScene('identity-callers', roles.map((as): Step => get(identity(), { as }))),
  scene('oversize-bodies', [
    put(cfg(), { setupWorktree: [huge] }), put(shared(), { setupWorktree: [huge] }),
    post(dirRoute, { path: huge }), post(sessionRoute, { sessionId: S1, directory: huge }),
  ]),
];

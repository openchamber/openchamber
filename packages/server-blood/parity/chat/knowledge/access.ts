// Every address of the group as every kind of caller, with a good request and with a broken one.
import type { Json } from '../../model.ts';
import type { Ask, Role, Scene, Step } from '../play.ts';

const P = `path_${Buffer.from('/p/project', 'utf8').toString('base64url')}`;
const context = `/api/project-context/${P}`;
const received = `/api/openchamber/received-pages`;
const page = `${received}/rp_${'0'.repeat(32)}`;
const sent = '/api/openchamber/sessions/ses_scene0001/share-pages/call_1';
const place = '?directory=/p/project';
type Row = [method: string, path: string, body?: Json];
const reads: Row[] = [
  ['GET', `/api/agent-memory?scope=global&projectId=${P}`], ['GET', `/api/agent-memory/all?projectId=${P}`],
  ['GET', received], ['GET', page], ['GET', `${page}/document`], ['GET', `${received}/config`],
  ['GET', sent], ['GET', `${sent}/preview`], ['GET', '/api/openchamber/share-pages/sent'], ['GET', '/api/openchamber/share-pages/waiting'],
  ['GET', context], ['GET', `${context}/plans/p1`], ['GET', `/api/projects/${P}/config`], ['GET', `/api/projects/${P}/identity`],
  ['GET', `/api/walkthrough${place}`], ['GET', `/api/walkthrough/pr-diff${place}&number=1`], ['GET', `/api/walkthrough/pr-file${place}&number=1&path=a`], ['GET', `/api/walkthrough/progress${place}`],
];
const writes: Row[] = [
  ['PATCH', `/api/agent-memory/m1?scope=global&projectId=${P}`, { title: 'New' }], ['DELETE', `/api/agent-memory/m2?scope=global&projectId=${P}`],
  ['POST', '/api/agent-memory/dream/undo', { scope: 'global' }], ['POST', '/api/openchamber/directory', { path: '/p/other' }],
  ['POST', received, { url: 'https://share.example.com/p/x' }], ['POST', `${page}/answer`, { value: 1 }], ['POST', `${page}/archive`, { archived: true }],
  ['POST', `${page}/open`, { pin: '123456' }], ['POST', `${page}/status`, {}],
  ['POST', `${sent}/archive`, { archived: true }], ['POST', `${sent}/document`, {}], ['POST', `${sent}/send`, { recipients: ['one'] }],
  ...['cancel', 'contact', 'dismiss', 'resend'].map((act): Row => ['POST', `${sent}/recipients/r1/${act}`, {}]),
  ['POST', '/api/openchamber/share-pages/walkthrough', { directory: '/p/project' }],
  ['POST', `${context}/notes`, { body: 'New' }], ['PATCH', `${context}/notes/n1`, { body: 'Changed' }], ['DELETE', `${context}/notes/n2`],
  ['POST', `${context}/plans`, { title: 'New', body: 'x' }], ['PATCH', `${context}/plans/p1`, { title: 'Changed' }], ['PUT', `${context}/plans/p1`, { raw: '# Raw' }],
  ['PUT', `${context}/plans/p1/session`, { sessionId: 'ses_a' }], ['POST', `${context}/plans/p1/share`, {}], ['POST', `${context}/plans/p1/unshare`, {}], ['DELETE', `${context}/plans/p2`],
  ['POST', `${context}/todos`, { text: 'New' }], ['PATCH', `${context}/todos/t1`, { completed: true }], ['DELETE', `${context}/todos/t2`], ['PUT', `${context}/todos`, { todos: [] }],
  ['PUT', `/api/projects/${P}/config`, { actions: [] }], ['PUT', `/api/projects/${P}/config/shared`, { shared: false }], ['POST', '/api/projects/session-directory', { directory: '/p/other' }],
  ['POST', '/api/tracked-items/interest', { directory: '/p/project', items: [] }], ['POST', '/api/tracked-items/presence', { visible: true }], ['POST', '/api/tracked-items/refresh', { directory: '/p/project' }],
  ['POST', '/api/walkthrough/cancel', { directory: '/p/project' }], ['POST', '/api/walkthrough/generate', { directory: '/p/project' }],
];
const files: Record<string, Json> = {
  'data/memory.json': { version: 1, entries: ['m1', 'm2'].map((id) => ({ id, title: id, body: id, type: 'fact', createdAt: 1, updatedAt: 1 })) },
  [`data/projects/${P}/context.json`]: { version: 1, notes: ['n1', 'n2'].map((id) => ({ id, body: id, createdAt: 1, updatedAt: 1, source: 'manual', pinned: false })),
    todos: ['t1', 't2'].map((id) => ({ id, text: id, completed: false, createdAt: 1 })), plans: ['p1', 'p2'].map((id) => ({ id, file: `${id}.md`, title: id, createdAt: 1, pinned: false })) },
  [`data/projects/${P}/plans/p1.md`]: '# One\n', [`data/projects/${P}/plans/p2.md`]: '# Two\n',
};
const roles: Role[] = ['owner', 'none', 'wrong cookie', 'foreign origin', 'no origin', 'device', 'hub', 'revoked'];
const ask = ([method, path, body]: Row, as: Role): Ask => ({ method, path, as, ...(body === undefined ? {} : { body }) });
const broken = ([method, path]: Row, as: Role): Ask => ({ method, path, as, raw: '{"a"', type: 'application/json' });
const scene = (id: string, steps: Step[]): Scene => ({ id: `access-${id}`, steps, files, settings: { agentMemoryToolEnabled: true }, watch: ['^projects/', '^memory'] });

export const scenes: Scene[] = roles.flatMap((role) => {
  const name = role.replace(' ', '-');
  return [
    scene(`${name}-read`, reads.map((row) => ask(row, role))),
    scene(`${name}-write`, [...writes.map((row) => ask(row, role)), { look: 'after' }]),
    scene(`${name}-broken`, [...writes.map((row) => broken(row, role)), { look: 'after' }]),
  ];
});

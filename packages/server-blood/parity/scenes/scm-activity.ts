// The Source board reads again when a turn ended in a folder: what the windows hear, also on a machine that keeps
// projects for other computers.
import { scene, type Json, type Scene } from '../scm/build.ts';

const out: Scene[] = [];
let n = 0;
// Long ago, so that a recording and a later run name the same moment.
const then = Date.UTC(2025, 0, 1);
const clones = { 'github.com/acme/widget': '/p/kept/widget' };
const keeps = { 'kept/widget/README.md': 'kept', 'data/satellites.json': { version: 1, hubs: { hub_one: [{ identity: 'github.com/acme/widget', cloneUrl: 'https://github.com/acme/widget.git' }] }, clones } };
const ev = (type: string, id: string, directory: string | null, data: Record<string, Json> = {}): Json => ({
  id: `evt_act${n += 1}`, type, created: then, ...(directory === null ? {} : { location: { directory } }), data: { sessionID: id, ...data } });
const add = (name: string, events: (id: string) => Json[], files: Scene['files'] = {}, folder = '/p/project') => {
  const id = `ses_dailyk9${n += 1}`;
  // The announcement comes three seconds after the turn.
  out.push(scene(`source board: ${name}`, [{ target: '', events: events(id), settle: 4500 }], { listen: { stream: '/api/openchamber/events', only: 'source-control' }, files,
    skip: '^push-open-tags|^tracked-items', core: Object.fromEntries([id, `${id}b`].map((one) => [`GET /api/session/${one}`, row(one, folder)])) as Scene['core'] }));
};
const row = (id: string, directory: string): Json => ({ json: { data: { id, title: 'Tidy the shed', location: { directory }, time: { created: 1, updated: 2, idle: 3 }, cost: 0, tokens: {} } } });
const turn = (id: string, folder: string | null, end = 'session.execution.succeeded', data: Record<string, Json> = {}) => [ev('session.execution.started', id, folder), ev(end, id, folder, data)];
for (const [place, folder, files] of [['a project', '/p/project', {}], ['a project kept for another computer', '/p/kept/widget', keeps]] as const) {
  add(`${place}, a turn succeeded`, (id) => turn(id, folder), files, folder);
  add(`${place}, a turn failed`, (id) => turn(id, folder, 'session.execution.failed', { error: { type: 'provider.auth', message: 'no' } }), files, folder);
  add(`${place}, a turn was stopped`, (id) => turn(id, folder, 'session.execution.interrupted', { reason: 'user' }), files, folder);
  add(`${place}, two chats`, (id) => [...turn(id, folder), ...turn(`${id}b`, folder)], files, folder);
}
add('a turn of no folder', (id) => turn(id, null));
export default out;

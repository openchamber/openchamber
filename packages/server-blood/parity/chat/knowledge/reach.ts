// Projects beside the launch folder: their environment variables, and adding them without the mark of the act.
import type { Json } from '../../model.ts';
import type { Ask, Role, Scene, Step } from '../play.ts';

const pid = (place: string) => `path_${Buffer.from(place, 'utf8').toString('base64url')}`;
const P = pid('/p/project');
const O = pid('/p/other');
const NEW = pid('/p/fresh');
const env = (id: string, tail = '') => `/api/environment/projects/${id}${tail}`;
const SETTINGS = '/api/config/settings';
const get = (path: string, as?: Role): Ask => ({ path, ...(as ? { as } : {}) });
const put = (path: string, body: Json, as?: Role): Ask => ({ method: 'PUT', path, body, ...(as ? { as } : {}) });
const reload = (id: string, as?: Role): Ask => ({ method: 'POST', path: env(id, '/reload'), ...(as ? { as } : {}) });
const row = (place: string, more: Record<string, Json> = {}): Json => ({ id: pid(place), path: place, addedAt: 1700000000000, ...more });
const roles: Role[] = ['none', 'wrong cookie', 'foreign origin', 'no origin', 'device', 'hub', 'revoked'];
const two = { projects: [row('/p/project'), row('/p/other')], activeProjectId: P };
const gone = { projects: [row('/p/project'), row('/p/gone')], activeProjectId: P };
const scene = (id: string, steps: Step[], more: Partial<Scene> = {}): Scene => ({
  // The news of saved settings belongs to another stream.
  id: `reach-${id}`, steps, settings: two, quiet: ['^openchamber:settings-changed$'], watch: ['^environment\\.json$'], files: { 'fresh/a.txt': 'a', 'later/a.txt': 'a' }, ...more,
});
const filled: Json = { variables: { ONE: '1', TWO: 'two words' }, command: 'echo FROM=command', agents: false };
const add = (...rows: Json[]): Json => ({ projects: rows });

export const scenes: Scene[] = [
  scene('environment-other', [
    get(env(O)), put(env(O), filled), get(env(O)), get(env(P)), reload(O), get(env(O)),
    put(env(P), { variables: { MINE: 'x' }, command: 'echo A=1; echo B=2' }), reload(P), get(env(O)),
    put(env(O), { variables: { ONE: null } }), get(env(O)), get(env(P)), put(env(O), { command: null }), reload(O), { restart: 'stop' }, get(env(O)), get(env(P)),
  ]),
  scene('environment-unsaved', [
    get(env(NEW)), put(env(NEW), { variables: { ONE: '1' } }), get(env(NEW)), reload(NEW),
    get(env('any-name_1')), put(env('any-name_1'), { variables: { ONE: '1' }, command: 'echo A=1' }), get(env('any-name_1')), reload('any-name_1'),
    get(env('bad.name')), get(env('__proto__')), put(env('bad%20name'), {}), reload('bad.name'), get(env('x'.repeat(513))),
  ]),
  scene('environment-gone', [
    get(env(pid('/p/gone'))), put(env(pid('/p/gone')), { command: 'echo A=1' }), reload(pid('/p/gone')), get(env(pid('/p/gone'))),
  ], { settings: gone }),
  scene('environment-callers', roles.flatMap((as): Step[] => [get(env(O), as), put(env(O), { variables: { ROLE: as } }, as), reload(O, as)])),
  scene('add-unmarked', [
    put(SETTINGS, add(row('/p/project'), row('/p/other'), row('/p/fresh', { label: 'Fresh' }))), get(SETTINGS), get(env(NEW)), reload(NEW),
    put(SETTINGS, { ...add(row('/p/later')) as Record<string, Json>, activeProjectId: pid('/p/later'), lastDirectory: '/p/later' }), get(SETTINGS), { restart: 'stop' }, get(SETTINGS),
  ]),
  scene('add-unmarked-odd', [
    put(SETTINGS, add(row('/p/project'), row('/p/missing'))), get(SETTINGS),
    put(SETTINGS, add(row('/p/project'), row('/p/fresh/a.txt'))), get(SETTINGS),
    put(SETTINGS, add(row('/p/project'), row('/p/fresh', { id: 'my-own-id' }))), get(SETTINGS),
    put(SETTINGS, add(row('/p/project'), row('/p/later/'))), get(SETTINGS),
  ]),
  scene('add-odd-marked', [
    put(SETTINGS, { projects: [row('/p/missing'), row('/p/fresh')], projectAdditions: { [pid('/p/missing')]: 0, [NEW]: 0 } }), get(SETTINGS),
    put(SETTINGS, { projects: [row('/p/later', { id: 'mine' })], activeProjectId: 'mine' }), get(SETTINGS),
    put(SETTINGS, { projects: [row('/p/other', { id: 'theirs', label: 'Renamed' })] }), get(SETTINGS),
  ]),
  scene('add-beside-gone', [put(SETTINGS, add(row('/p/project'), row('/p/gone'), row('/p/fresh'))), get(SETTINGS), put(SETTINGS, add(row('/p/fresh'))), get(SETTINGS)], { settings: gone }),
  scene('add-after-removal', [
    put(SETTINGS, { projects: [row('/p/project')], projectRemovals: { [O]: 0 } }), get(SETTINGS),
    put(SETTINGS, add(row('/p/project'), row('/p/other'))), get(SETTINGS),
    put(SETTINGS, { projects: [row('/p/project'), row('/p/other')], projectAdditions: { [O]: 1 } }), get(SETTINGS),
    put(SETTINGS, { projects: [row('/p/project'), row('/p/other'), row('/p/fresh'), row('/p/later')], projectAdditions: { [NEW]: 1 } }), get(SETTINGS),
  ]),
  scene('switch-active', [
    put(SETTINGS, { activeProjectId: O }), get(SETTINGS), { restart: 'stop' }, get(SETTINGS),
    put(SETTINGS, { activeProjectId: NEW }), get(SETTINGS), put(SETTINGS, { activeProjectId: '' }), put(SETTINGS, { activeProjectId: 7 }), get(SETTINGS),
  ]),
  scene('add-unmarked-callers', roles.map((as) => put(SETTINGS, add(row('/p/project'), row('/p/other'), row('/p/fresh')), as)).concat(get(SETTINGS))),
];

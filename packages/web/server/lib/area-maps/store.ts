import { z } from 'zod';
import type { SqliteConnection } from '../message-search/sqlite.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { openOrchestrator } from '../orchestrator/database.js';
import { areaMapSchema, type AreaMap } from './contracts.js';

const BINDING_AGE_MS = 90 * 24 * 60 * 60 * 1000;
const row = z.object({ id: z.string(), body: z.string() });
const binding = z.object({ project: z.string(), areas: z.string() });
const readBody = (body: string) => areaMapSchema.parse(JSON.parse(body));

export function createAreaMapStore(dataDir: string) {
  let connection: SqliteConnection | undefined;
  let closed = false;
  const open = () => {
    if (closed) throw new OpenChamberControlError('Area maps are closed: OpenChamber is stopping', 503);
    return connection ??= openOrchestrator(dataDir);
  };

  const read = (project: string, id: string) => {
    const found = open().get('SELECT id,body FROM area_maps WHERE project=? AND id=?', [project, id]);
    return found ? readBody(row.parse(found).body) : null;
  };
  const list = (project: string) => open().all('SELECT id,body FROM area_maps WHERE project=? ORDER BY id', [project])
    .map((value) => row.parse(value)).map(({ id, body }) => ({ id, map: readBody(body) }));
  const ids = (project: string) => open().all('SELECT id FROM area_maps WHERE project=? ORDER BY id', [project])
    .map((value) => z.string().parse(value.id));
  const change = (project: string, id: string, next: (current: AreaMap | null) => AreaMap) => open().transaction(() => {
    const map = areaMapSchema.parse(next(read(project, id)));
    open().run('INSERT INTO area_maps(project,id,body) VALUES(?,?,?) ON CONFLICT(project,id) DO UPDATE SET body=excluded.body',
      [project, id, JSON.stringify(map)]);
    return map;
  });
  const bind = (session: string, project: string, areas: string[], at: number) => open().transaction(() => {
    open().run('DELETE FROM area_map_sessions WHERE at<?', [at - BINDING_AGE_MS]);
    open().run('INSERT OR REPLACE INTO area_map_sessions(session,project,areas,at) VALUES(?,?,?,?)', [session, project, JSON.stringify(areas), at]);
  });
  const bound = (session: string) => {
    const found = open().get('SELECT project,areas FROM area_map_sessions WHERE session=?', [session]);
    if (!found) return null;
    const { project, areas } = binding.parse(found);
    return { project, areas: z.array(z.string()).parse(JSON.parse(areas)) };
  };
  const close = () => { closed = true; connection?.close(); connection = undefined; };
  return { read, list, ids, change, bind, bound, close };
}

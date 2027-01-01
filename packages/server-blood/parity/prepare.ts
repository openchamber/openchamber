// Gathers what the search needs: request values, body schemas, the state every
// sequence starts from, and what the servers ask OpenCode on their own.
//   bun prepare.ts <group> <state.json> <catalog.json>
import path from 'node:path';
import { harvest } from './harvest.ts';
import { bodiesOf, groups, valueTable, type Catalog, type Json } from './model.ts';
import { Pair } from './compare.ts';
import type { Server } from './stand.ts';

const [name = '', statePath = '', out = ''] = process.argv.slice(2);
const group = groups[name];
if (!group || !out) throw new Error(`Usage: prepare.ts <${Object.keys(groups).join('|')}> <state.json> <catalog.json>`);
const { old, servers } = await Bun.file(statePath).json() as { old: string; servers: Server[] };
const began = performance.now();
const { keys, values, files, literals } = await harvest(old, group.sources, group.registry);
keys.push('notARealSetting');
const wanted = new Set(keys);
const a = servers[0] as Server;
const bodies: Catalog['bodies'] = {};
let schemas = 0;
for (const route of group.routes.filter((item) => item.body === 'schema')) {
  const target = a.url + Object.entries(route.params ?? {}).reduce((text, [key, list]) => text.replace(`{${key}}`, list[0] ?? 'x'), route.path);
  const known = new Map<string, Parameters<typeof bodiesOf>[0][number]>();
  // A handler can check a second schema only after the first one passes.
  for (let round = 0; round < 3; round += 1) for (const body of [{ parity: round }, ...bodiesOf([...known.values()]).slice(0, 6)]) {
    await fetch(target, { method: route.method, body: JSON.stringify(body), headers: { cookie: a.cookie, origin: a.url, 'content-type': 'application/json' } });
    for (const schema of await (await fetch(`${a.hook}/schemas`, { method: 'POST', body: JSON.stringify({ body }) })).json()) known.set(JSON.stringify(schema), schema);
  }
  schemas += known.size;
  bodies[`${route.method} ${route.path}`] = bodiesOf([...known.values()]);
  if (known.size === 0) console.log(`no schema seen for ${route.method} ${route.path}`);
}
// Two idle seconds show the background requests.
for (const server of servers) await fetch(server.stub);
await Bun.sleep(4000);
const background = new Set<string>(['GET /api/info', 'GET /api/event', 'GET /api/plugin', 'GET /api/location', 'GET /api/session', 'GET /api/session/active', 'GET /api/experimental/automation']);
for (const server of servers) for (const item of await (await fetch(server.stub)).json()) background.add(`${item.method} ${item.path.split('?')[0]}`);
// Every sequence starts from the profile the old server makes of a new one:
// migrations are done, and their old dates show which writes keep a date.
const readText = (file: string) => Bun.file(path.join(a.dir, 'data', file)).text();
const read = async (file: string): Promise<Json> => { const text = await readText(file); try { return JSON.parse(text) as Json; } catch { return text; } };
const project = 'path_L3AvcHJvamVjdA';
const pair = new Pair(group, { keys, values, bodies, schemas, background: [], ignored: {}, baseline: {
  'settings.json': JSON.stringify({ projects: [{ id: project, path: '/p/project', label: 'Lab', addedAt: 1700000000000 }], activeProjectId: project, lastDirectory: '/p/project', nodeIcon: 'server' }),
  'preferences.json': JSON.stringify({ version: 1, fields: {} }) } }, [a]);
await pair.reset();
// Migrations run on a read, so read after the write.
const headers = { cookie: a.cookie, origin: a.url, 'content-type': 'application/json' };
for (const body of ['{"locale":"en"}', '{"locale":"uk"}']) {
  await fetch(`${a.url}/api/config/settings`, { method: 'PUT', body, headers });
  await fetch(`${a.url}/api/config/settings`, { headers });
  await Bun.sleep(1200);
}
const baseline: Catalog['baseline'] = {};
for (const file of group.state) {
  let value: Json;
  try { value = await read(file); }
  catch {
    if (file !== 'cloudflare-managed-remote-tunnels.json') throw new Error(`Missing state file ${file}`);
    value = { version: 1, tunnels: [] };
  }
  baseline[file] = file === 'jwt-secret' ? String(value) : JSON.stringify(value, (key, value) => (key === 'updatedAt' ? 1700000000000 : value), 2);
}
const catalog: Catalog = { keys, values: Object.fromEntries(Object.entries(values).filter(([key]) => wanted.has(key))), bodies, schemas, background: [...background], ignored: {}, baseline };
// Which values does the old server keep? One request carries a value of many keys.
const fields = group.routes.find((route) => route.body === 'fields');
let tried = 0;
if (fields) {
  const table = valueTable(catalog);
  const state = new Pair(group, catalog, [a]);
  await state.reset();
  const longest = Math.max(...Object.values(table).map((list) => list.length));
  let last: Record<string, Json> = {};
  for (let v = 0; v < longest; v += 1) {
    // Start again from time to time: every kept value makes the next save slower.
    if (v % 8 === 7) await state.reset();
    for (let from = 0; from < keys.length; from += 40) {
    const some = keys.slice(from, from + 40).filter((key) => (table[key]?.length ?? 0) > v);
    if (some.length === 0) continue;
    const send = async (list: string[]): Promise<void> => {
      const body = Object.fromEntries(list.map((key) => [key, table[key]?.[v] as Json]));
      const answer = await fetch(a.url + fields.path, { method: fields.method, body: JSON.stringify(body), headers });
      tried += 1;
      if (!answer.ok) { if (list.length === 1) catalog.ignored[list[0] as string] = [...catalog.ignored[list[0] as string] ?? [], v]; else { await send(list.slice(0, list.length / 2)); await send(list.slice(list.length / 2)); } return; }
      const now: Record<string, Json> = {};
      const prefs = (await read('preferences.json')).fields;
      Object.assign(now, await read('settings.json'), Object.fromEntries(Object.entries(prefs).map(([key, item]) => [key, (item as { value: Json }).value])), await answer.json());
      for (const key of list) if (!Object.hasOwn(now, key) || Bun.deepEquals(now[key], last[key]) && !Bun.deepEquals(now[key], body[key])) catalog.ignored[key] = [...catalog.ignored[key] ?? [], v];
      last = now;
    };
    await send(some);
    }
  }
  const all = Object.values(table).reduce((sum, list) => sum + list.length, 0);
  console.log(`${all} values of ${keys.length} keys, the old server ignores ${Object.values(catalog.ignored).flat().length}, ${tried} requests`);
}
await Bun.write(out, JSON.stringify(catalog));
console.log(`${files} files, ${literals} literals, ${keys.length} keys, ${schemas} zod schemas, bodies ${Object.values(bodies).map((list) => list.length).join('/')}, background ${[...background].join(', ')}, ${Math.round(performance.now() - began)} ms`);

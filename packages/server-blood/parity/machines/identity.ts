import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Json } from '../model.ts';
import { fields, isFields, parsed, rows } from './fields.ts';
import { hubIdentity, startServer, stopAll, type Server } from './world.ts';

const [old = '', blood = ''] = process.argv.slice(2);
const ID = `path_${Buffer.from('/p/project').toString('base64url')}`;
type Kind = 'old' | 'blood';
const options = { old, blood, identity: hubIdentity, keep: true };
const read = (server: Server): { [key: string]: Json } => { try { return fields(parsed(readFileSync(path.join(server.dir, 'data/settings.json'), 'utf8'))); } catch { return {}; } };
const ask = async (server: Server, at: string, method = 'GET', body?: Json) => {
  const init: RequestInit = { method, headers: { cookie: server.cookie, origin: server.url, 'content-type': 'application/json' } };
  if (body !== undefined) init.body = JSON.stringify(body);
  return fields(parsed(await (await fetch(server.url + at, init)).text()));
};
const start = async (name: string, kind: Kind) => {
  const server = await startServer(name, kind, options);
  const up = performance.now();
  let icon: Json = null; let after = -1;
  while (performance.now() - up < 6000 && !icon) { icon = read(server).nodeIcon ?? null; if (icon) after = Math.round(performance.now() - up); else await Bun.sleep(50); }
  return { server, icon, after, id: (await ask(server, '/health')).serverId ?? null };
};
const stop = async (server: Server) => { server.child.kill('SIGTERM'); await server.child.exited; await Bun.sleep(3000); };
let bad = 0;
const same = (what: string, left: Json, right: Json) => { const ok = JSON.stringify(left) === JSON.stringify(right); if (!ok) bad += 1; console.log(`${ok ? 'same' : 'DIFFERENT'} ${what}: ${JSON.stringify(left)}${ok ? '' : ` | ${JSON.stringify(right)}`}`); };
try {
  const fresh = await Promise.all([start('new-old', 'old'), start('new-blood', 'blood')]);
  const [first, second] = fresh;
  if (!second.id) { bad += 1; console.log('DIFFERENT the new server does not know itself'); }
  same('picture on a new profile', first.icon, second.icon);
  console.log(`picture after: old ${first.after} ms, blood ${second.after} ms`);
  if (second.after < 0 || second.after > Math.max(first.after, 0) + 1000) { bad += 1; console.log('DIFFERENT the picture comes late'); }
  same('fields of settings.json', Object.keys(read(first.server)).sort(), Object.keys(read(second.server)).sort());
  for (const item of fresh) {
    const made = await ask(item.server, '/api/config/settings', 'PUT', { projects: [{ id: ID, path: '/p/project', label: 'First' }], activeProjectId: ID });
    await ask(item.server, '/api/config/settings', 'PUT', { nodeIcon: 'tower' });
    const projects = made.projects;
    const paths = projects === undefined || projects === null ? made : rows(projects).map((project) => (isFields(project) ? project.path : undefined));
    console.log(`first project of ${item.server.kind}: ${JSON.stringify(paths)}`);
  }
  const plain = (value: Json) => parsed(JSON.stringify(value ?? null).replace(/"(addedAt|lastOpenedAt)":\d+/g, '"$1":0'));
  same('projects after the first one', plain(read(first.server).projects ?? null), plain(read(second.server).projects ?? null));
  same('chosen picture', read(first.server).nodeIcon ?? null, read(second.server).nodeIcon ?? null);
  await Promise.all(fresh.map((item) => stop(item.server)));
  for (const item of fresh) {
    const kind: Kind = item.server.kind === 'old' ? 'blood' : 'old';
    const next = await start(`new-${item.server.kind}`, kind);
    same(`identity of a profile of ${item.server.kind} under ${kind}`, item.id, next.id);
    same(`picture of a profile of ${item.server.kind} under ${kind}`, read(next.server).nodeIcon ?? null, 'tower');
    await stop(next.server);
  }
} finally { await stopAll(); }
process.exit(bad ? 1 : 0);

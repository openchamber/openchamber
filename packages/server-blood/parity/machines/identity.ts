// What a server calls itself on a new profile and on the profile of the other server, started as the CLI starts it:
// nobody names it, Relay stays off. Also when the picture of the computer is saved and what becomes of the first project.
//   unshare -rn sh -c 'ip link set lo up; bun machines/identity.ts <old checkout> <blood binary>'
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Json } from '../model.ts';
import { hubIdentity, startServer, stopAll, type Server } from './world.ts';

const [old = '', blood = ''] = process.argv.slice(2);
const ID = `path_${Buffer.from('/p/project').toString('base64url')}`;
type Kind = 'old' | 'blood';
const options = { old, blood, identity: hubIdentity, keep: true };
const read = (server: Server): { [key: string]: Json } => { try { return JSON.parse(readFileSync(path.join(server.dir, 'data/settings.json'), 'utf8')) as { [key: string]: Json }; } catch { return {}; } };
const ask = async (server: Server, at: string, method = 'GET', body?: Json) => await (await fetch(server.url + at, { method, headers: { cookie: server.cookie, origin: server.url, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })).json() as { [key: string]: Json };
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
  const fresh = await Promise.all((['old', 'blood'] as Kind[]).map((kind) => start(`new-${kind}`, kind)));
  const [first, second] = fresh as [typeof fresh[0], typeof fresh[0]];
  if (!second.id) { bad += 1; console.log('DIFFERENT the new server does not know itself'); }
  same('picture on a new profile', first.icon, second.icon);
  console.log(`picture after: old ${first.after} ms, blood ${second.after} ms`);
  if (second.after < 0 || second.after > Math.max(first.after, 0) + 1000) { bad += 1; console.log('DIFFERENT the picture comes late'); }
  same('fields of settings.json', Object.keys(read(first.server)).sort(), Object.keys(read(second.server)).sort());
  for (const item of fresh) {
    const made = await ask(item.server, '/api/config/settings', 'PUT', { projects: [{ id: ID, path: '/p/project', label: 'First' }], activeProjectId: ID });
    await ask(item.server, '/api/config/settings', 'PUT', { nodeIcon: 'tower' });
    console.log(`first project of ${item.server.kind}: ${JSON.stringify((made.projects as Json[] | undefined)?.map((project) => (project as { path: string }).path) ?? made)}`);
  }
  const plain = (value: Json) => JSON.parse(JSON.stringify(value ?? null).replace(/"(addedAt|lastOpenedAt)":\d+/g, '"$1":0')) as Json;
  same('projects after the first one', plain(read(first.server).projects ?? null), plain(read(second.server).projects ?? null));
  same('chosen picture', read(first.server).nodeIcon ?? null, read(second.server).nodeIcon ?? null);
  await Promise.all(fresh.map((item) => stop(item.server)));
  // Each profile goes to the other server.
  for (const item of fresh) {
    const kind: Kind = item.server.kind === 'old' ? 'blood' : 'old';
    const next = await start(`new-${item.server.kind}`, kind);
    same(`identity of a profile of ${item.server.kind} under ${kind}`, item.id, next.id);
    same(`picture of a profile of ${item.server.kind} under ${kind}`, read(next.server).nodeIcon ?? null, 'tower');
    await stop(next.server);
  }
} finally { await stopAll(); }
process.exit(bad ? 1 : 0);

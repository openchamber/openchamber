import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Json } from '../model.ts';
import { hubIdentity, peerIdentity, serverIdOf, startServer, stopAll, type Server } from './world.ts';

const [old = '', blood = '', only = '.', all = ''] = process.argv.slice(2);
if (!old || !blood) throw new Error('Usage: gate.ts <old checkout> <blood binary> [regexp] [all]');
const wanted = new RegExp(only);
const never = /shutdown|restart|relaunch|\/update|upgrade|install|client-auth|auth\/(reset|session)|tunnel\/start|relay\/enable|sign-?out|logout|\/reload|managed|opencode\/(stop|start)|dictation|speech|tts|voice|factory/i;
const filled = (address: string) => address.replace(/\{([\w.]+)\}|:(\w+)/g, (_, one, two) => /session/i.test(one ?? two) ? 'ses_invented0000001' : 'invented').replace(/\{\}/g, 'invented').replace(/\*\w*$/, 'x');

const routes = readFileSync(path.join(import.meta.dir, '../../lab/routes/old-server.tsv'), 'utf8').split('\n').slice(1).filter(Boolean)
  .map((line) => { const [group = '', method = '', address = ''] = line.split('\t'); return { group: group.slice(0, 2), method, address }; })
  .filter((route) => /^(GET|POST|PUT|PATCH|DELETE)$/.test(route.method) && route.address.startsWith('/') && wanted.test(`${route.method} ${route.address}`))
  .filter((route) => route.method === 'GET' || !never.test(route.address));

const keys = new Map<Server, { hub: string; device: string }>();
const ask = async (server: Server, who: 'hub' | 'device', method: string, target: string, folder: string) => {
  const found = keys.get(server);
  if (!found) throw new Error('No keys for server');
  const headers = new Map<string, string>([['authorization', `Bearer ${found[who]}`], ['accept-encoding', 'identity']]);
  if (folder) { headers.set('x-opencode-directory', encodeURIComponent(folder)); headers.set('x-opencode-directory-encoding', 'uri'); }
  if (method !== 'GET') headers.set('content-type', 'application/json');
  const end = new AbortController();
  const timer = setTimeout(() => end.abort(), 6000);
  try {
    const options: RequestInit = { method, headers: Object.fromEntries(headers), signal: end.signal, redirect: 'manual' };
    if (!/GET|DELETE/.test(method)) options.body = '{}';
    const answer = await fetch(server.url + target, options);
    const text = /event-stream/.test(answer.headers.get('content-type') ?? '') ? 'stream' : (await answer.text()).replaceAll(/\s+/g, ' ').slice(0, 160);
    end.abort();
    return `${answer.status}${answer.status >= 400 ? ` ${text}` : ''}`;
  } catch { return 'none'; } finally { clearTimeout(timer); }
};

try {
  const servers = await Promise.all((['old', 'blood'] as const).map((kind) => startServer(`gate-${kind}`, kind, { old, blood, identity: hubIdentity })));
  for (const server of servers) {
    const make = async (body: Json) => {
      const made: { token?: string } = await (await fetch(`${server.url}/api/client-auth/clients`, { method: 'POST', body: JSON.stringify(body), headers: { cookie: server.cookie, origin: server.url, 'content-type': 'application/json' } })).json();
      return made.token ?? 'none';
    };
    keys.set(server, { device: await make({ label: 'Phone' }), hub: await make({ label: 'Hub', clientKind: 'hub', hubServerId: serverIdOf(peerIdentity) }) });
  }
  for (const made of keys.values()) if (made.hub === 'none' || made.device === 'none') throw new Error('A key was not made');
  let count = 0;
  for (const route of routes) for (const folder of ['', '/p/project']) {
    const target = filled(route.address);
    const row: string[] = [];
    for (const server of servers) for (const who of ['hub', 'device'] as const) row.push(await ask(server, who, route.method, target, folder));
    const [oldHub = '', oldDevice = '', bloodHub = '', bloodDevice = ''] = row;
    const same = oldHub === bloodHub || ((oldHub === oldDevice) && (bloodHub === bloodDevice));
    if (!same) count += 1;
    if (same && !all) continue;
    console.log(`${route.group} ${route.method} ${route.address}${folder ? ' +folder' : ''} | hub ${oldHub} -> ${bloodHub} | device ${oldDevice} -> ${bloodDevice}`);
  }
  console.log(`${routes.length * 2} requests, ${count} differences`);
} finally { await stopAll(); }

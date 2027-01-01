// What extensions cost a server at rest, in percent of one processor, both servers side by side.
//   bun extensions/idle.ts <state.json of a stand with --world> [seconds]
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { seeds, type Files } from './fixtures.ts';
import { transferFrame } from './scenes.ts';
import type { Server } from '../stand.ts';

const [state, seconds = '20'] = process.argv.slice(2);
const servers = (JSON.parse(readFileSync(state as string, 'utf8')) as { servers: Server[] }).servers;
const portOf = (server: Server) => Number(new URL(server.url).port);
// The process that listens, found by the socket it holds.
const processOf = (port: number) => {
  const inode = readFileSync('/proc/net/tcp', 'utf8').split('\n').map((line) => line.trim().split(/\s+/)).find((row) => row[3] === '0A' && Number.parseInt((row[1] ?? '').split(':')[1] ?? '', 16) === port)?.[9];
  for (const pid of readdirSync('/proc').filter((name) => /^\d+$/.test(name))) {
    try { for (const fd of readdirSync(`/proc/${pid}/fd`)) if (Bun.spawnSync(['readlink', `/proc/${pid}/fd/${fd}`]).stdout.toString().includes(`[${inode}]`)) return Number(pid); } catch { /* another user's */ }
  }
  throw new Error(`Nobody listens on ${port}`);
};
const ticks = (pid: number) => { const row = readFileSync(`/proc/${pid}/stat`, 'utf8').replace(/^.*\) /s, '').split(' '); return Number(row[11]) + Number(row[12]); };
const pids = servers.map((server) => processOf(portOf(server)));
// The busiest threads, to see which one does not sleep.
const threads = (pid: number) => new Map(readdirSync(`/proc/${pid}/task`).map((id) => { const text = readFileSync(`/proc/${pid}/task/${id}/stat`, 'utf8'); const row = text.replace(/^.*\) /s, '').split(' '); return [`${id} ${text.slice(text.indexOf('(') + 1, text.lastIndexOf(')'))}`, Number(row[11]) + Number(row[12])] as const; }));
const measure = async (name: string) => {
  await Bun.sleep(5000);
  const from = pids.map(ticks);
  const before = pids.map(threads);
  await Bun.sleep(Number(seconds) * 1000);
  console.log(`${name}: ${servers.map((server, n) => `${server.name} ${((ticks(pids[n] as number) - (from[n] as number)) / Number(seconds)).toFixed(2)}%`).join(', ')}`);
  for (const [n, pid] of pids.entries()) console.log(`  ${servers[n]?.name}: ${[...threads(pid)].map(([id, now]) => [id, now - (before[n]?.get(id) ?? 0)] as const).filter(([, used]) => used > Number(seconds) / 2).map(([id, used]) => `${id} ${(used / Number(seconds)).toFixed(1)}%`).join(', ')}`);
};
const ask = (server: Server, method: string, target: string, body?: unknown) => fetch(server.url + target, { method, headers: { cookie: server.cookie, 'content-type': 'application/json', origin: server.url, 'sec-fetch-site': 'same-origin' }, ...(body ? { body: JSON.stringify(body) } : {}) });
const files: Files = seeds(['one', 'two', 'three'].map((id) => ({ id, options: { name: id, service: true, surface: true }, extra: { source: 'path', grants: ['service'] } })));

await measure('no extensions');
for (const server of servers) {
  for (const [name, value] of Object.entries(files)) {
    const full = path.join(server.dir, name);
    if (name.endsWith('/')) { mkdirSync(full, { recursive: true }); continue; }
    if (!existsSync(path.dirname(full))) mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, typeof value === 'string' ? value : value.text, { mode: 0o600 });
  }
  await ask(server, 'GET', '/api/guests');
  for (const id of ['one', 'two', 'three']) await ask(server, 'PUT', `/api/guests/${id}/capabilities`, { granted: ['service'] });
  for (const id of ['one', 'two', 'three']) { const answer = await ask(server, 'POST', `/api/guests/${id}/service/request`, { method: 'GET', path: '/state' }); if (!answer.ok) throw new Error(`${server.name} ${id} ${answer.status} ${await answer.text()}`); }
}
// Big compressed answers of one extension, and how long the others wait meanwhile.
for (const server of servers) {
  const big = () => fetch(`${server.url}/api/guests/one/service/transfer`, { method: 'POST', headers: { cookie: server.cookie, 'content-type': 'application/octet-stream', origin: server.url, 'sec-fetch-site': 'same-origin', 'accept-encoding': 'gzip' }, body: Buffer.from(transferFrame({ method: 'GET', path: '/make', query: { size: '60000000' }, responseType: 'bytes' }), 'base64') }).then((answer) => answer.arrayBuffer());
  let under = true;
  const bigs = Promise.all([big(), big(), big(), big()]).then((rows) => { under = false; return rows.map((row) => row.byteLength); });
  const waits: number[] = [];
  while (under) { const from = performance.now(); await (await ask(server, 'POST', '/api/guests/two/service/request', { method: 'GET', path: '/state' })).text(); waits.push(performance.now() - from); await Bun.sleep(5); }
  console.log(`${server.name}: beside four answers of ${(await bigs)[0]} bytes another extension answered ${waits.length} times, at worst after ${Math.max(...waits).toFixed(0)} ms`);
}
await measure('three extensions from folders, services running');
for (const server of servers) writeFileSync(path.join(server.dir, 'tmp/still'), 'yes');
const sockets = servers.flatMap((server) => ['one', 'two', 'three'].map((id) => {
  const at = new URL(server.url);
  const socket = net.connect(Number(at.port), at.hostname);
  socket.on('data', () => {});
  socket.write(`GET /api/guests/${id}/surface/ws?viewer=idle HTTP/1.1\r\nHost: ${at.host}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nCookie: ${server.cookie}\r\nOrigin: ${server.url}\r\nSec-Fetch-Site: same-origin\r\n\r\n`);
  return socket;
}));
await measure('three open panels with a still picture');
for (const socket of sockets) socket.destroy();

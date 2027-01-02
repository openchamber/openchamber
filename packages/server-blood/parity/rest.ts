// What servers cost while nobody asks them anything, and how fast they answer out of that rest.
//   bun rest.ts <state.json of a stand with --world --managed> [--seconds=180] [--only=empty,events,panels,terminal,delay] [--names=a,blood]
// Processor: percent of one core of the server process. Wakes: how often a second one of its threads went to sleep and came back.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { seeds } from './extensions/fixtures.ts';
import type { Server } from './stand.ts';

const [state, ...rest] = process.argv.slice(2);
const option = (name: string, or: string) => rest.find((item) => item.startsWith(`--${name}=`))?.slice(name.length + 3) ?? or;
const seconds = Number(option('seconds', '180'));
const only = option('only', 'empty,events,panels,terminal,delay').split(',');
const wanted = option('names', 'a,blood').split(',');
const servers = (JSON.parse(readFileSync(state as string, 'utf8')) as { servers: Server[] }).servers.filter((server) => wanted.includes(server.name));
const S = 'ses_rest00000001';

const processOf = (port: number) => {
  const inode = readFileSync('/proc/net/tcp', 'utf8').split('\n').map((line) => line.trim().split(/\s+/)).find((row) => row[3] === '0A' && Number.parseInt((row[1] ?? '').split(':')[1] ?? '', 16) === port)?.[9];
  for (const pid of readdirSync('/proc').filter((name) => /^\d+$/.test(name))) {
    try { for (const fd of readdirSync(`/proc/${pid}/fd`)) if (Bun.spawnSync(['readlink', `/proc/${pid}/fd/${fd}`]).stdout.toString().includes(`[${inode}]`)) return Number(pid); } catch { /* another user's */ }
  }
  throw new Error(`Nobody listens on ${port}`);
};
const pids = servers.map((server) => processOf(Number(new URL(server.url).port)));
type Look = { ran: number; woke: number };
// schedstat counts nanoseconds. The clock ticks of `stat` miss threads that run for less than one.
const threads = (pid: number) => new Map(readdirSync(`/proc/${pid}/task`).flatMap((id): [string, Look][] => {
  try {
    const status = readFileSync(`/proc/${pid}/task/${id}/status`, 'utf8');
    return [[id, { ran: Number(readFileSync(`/proc/${pid}/task/${id}/schedstat`, 'utf8').split(' ')[0]), woke: Number(/^voluntary_ctxt_switches:\s+(\d+)/m.exec(status)?.[1]) }]];
  } catch { return []; }
}));
const measure = async (name: string) => {
  await Bun.sleep(8000);
  const before = pids.map(threads);
  const from = performance.now();
  await Bun.sleep(seconds * 1000);
  const after = pids.map(threads);
  const took = (performance.now() - from) / 1000;
  for (const [n, server] of servers.entries()) {
    const rows = [...(after[n] as Map<string, Look>)].map(([id, now]) => ({ id, ran: now.ran - (before[n]?.get(id)?.ran ?? 0), woke: now.woke - (before[n]?.get(id)?.woke ?? 0) }));
    const sum = (key: 'ran' | 'woke') => rows.reduce((all, row) => all + row[key], 0);
    console.log(`${name}\t${server.name}\t${(sum('ran') / took / 1e7).toFixed(2)}%\t${(sum('woke') / took).toFixed(1)} wakes/s`);
    if (process.env.REST_THREADS) for (const row of rows.sort((a, b) => b.ran - a.ran).slice(0, Number(process.env.REST_THREADS))) console.log(`    ${row.id}\t${(row.ran / took / 1e7).toFixed(3)}%\t${(row.woke / took).toFixed(1)}/s`);
  }
};
const head = (server: Server) => ({ cookie: server.cookie, origin: server.url, 'sec-fetch-site': 'same-origin' });
const ask = (server: Server, method: string, target: string, body?: unknown) => fetch(server.url + target, { method, headers: { ...head(server), 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const open = async (server: Server, target: string) => {
  const socket = new WebSocket(server.url.replace('http', 'ws') + target, { headers: head(server) } as unknown as string[]);
  socket.binaryType = 'arraybuffer';
  await new Promise<void>((done, fail) => { socket.onopen = () => done(); socket.onerror = () => fail(new Error(`${server.name} refused ${target}`)); });
  return socket;
};
const said = (data: unknown) => (typeof data === 'string' ? data : Buffer.from(data as ArrayBuffer).toString());
// The next message that holds these words, and when it came.
const hear = (socket: WebSocket, words: string, patience = 20_000) => new Promise<number>((done) => {
  const late = setTimeout(() => { socket.removeEventListener('message', look); done(Number.NaN); }, patience);
  const look = (event: MessageEvent) => { if (!said(event.data).includes(words)) return; clearTimeout(late); socket.removeEventListener('message', look); done(performance.now()); };
  socket.addEventListener('message', look);
});
const show = (name: string, server: Server, times: number[]) => {
  const good = times.filter((one) => !Number.isNaN(one)).sort((a, b) => a - b);
  console.log(`${name}\t${server.name}\tmiddle ${good[Math.floor(good.length / 2)]?.toFixed(1)} ms, worst ${good.at(-1)?.toFixed(1)} ms, ${times.length - good.length} of ${times.length} never came`);
};

// An ordinary quiet OpenCode: it says which chats run, and its stream has a heartbeat.
for (const server of servers) await fetch(server.stub, { method: 'PUT', body: JSON.stringify({ 'GET /api/session/active': { body: { data: {} } },
  [`GET /api/session/${S}`]: { body: { data: { id: S, projectID: 'project-one', title: 'Rest', agent: 'build', location: { directory: '/p/project' }, time: { created: 1, updated: 2 } } } } }) });
const beat = setInterval(() => { for (const server of servers) void fetch(`${server.stub}/beat`, { method: 'POST', body: '[]' }); }, 10_000);

if (only.includes('empty')) await measure('no clients');
const streams = new Map<Server, WebSocket>();
if (only.some((name) => name !== 'empty')) for (const server of servers) streams.set(server, await open(server, '/api/global/event/ws'));
if (only.includes('events')) await measure('one event stream');

if (only.includes('delay')) {
  for (const server of servers) {
    const times: number[] = [];
    for (let i = 0; i < 20; i += 1) {
      await Bun.sleep(2500 + Math.random() * 1000);
      const title = `Rest ${server.name} ${i}`;
      const heard = hear(streams.get(server) as WebSocket, title);
      const from = performance.now();
      await fetch(`${server.stub}/events`, { method: 'POST', body: JSON.stringify([{ id: `evt_rest${i}`, created: Date.now(), type: 'session.renamed', location: { directory: '/p/project' }, data: { sessionID: S, title } }]) });
      times.push(await heard - from);
    }
    show('chat event', server, times);
  }
}
if (only.includes('delay') || only.includes('terminal')) {
  const shells = new Map<Server, WebSocket>();
  const frame = (value: unknown) => Buffer.from(`\x01${JSON.stringify(value)}`);
  for (const server of servers) {
    const made = await ask(server, 'POST', '/api/terminal/create', { cwd: '/p/project', sessionId: 'rest', cols: 80, rows: 24, shell: 'sh' });
    if (!made.ok) throw new Error(`${server.name} terminal ${made.status} ${await made.text()}`);
    const socket = await open(server, '/api/terminal/ws');
    socket.send(frame({ t: 'attach', v: 3, s: 'rest' }));
    shells.set(server, socket);
  }
  await Bun.sleep(1500);
  if (only.includes('terminal')) await measure('an open terminal nobody types in');
  if (only.includes('delay')) for (const server of servers) {
    const times: number[] = [];
    const socket = shells.get(server) as WebSocket;
    for (let i = 0; i < 20; i += 1) {
      await Bun.sleep(2500 + Math.random() * 1000);
      const heard = hear(socket, `rest-${100 + i}-end`);
      const from = performance.now();
      socket.send(frame({ t: 'write', v: 3, s: 'rest', d: `echo rest-$((100+${i}))-end\r` }));
      times.push(await heard - from);
    }
    show('terminal answer', server, times);
    // Words nobody typed for: only the shell wakes the server.
    const own: number[] = [];
    for (let i = 0; i < 8; i += 1) {
      const heard = hear(socket, `"own-${i}-`.slice(1), 9000);
      socket.send(frame({ t: 'write', v: 3, s: 'rest', d: `sleep 3; echo own-$((${i}))-$(date +%s%N)\r` }));
      let at = 0;
      const look = (event: MessageEvent) => { const found = new RegExp(`own-${i}-(\\d{19})`).exec(said(event.data)); if (found && !at) at = Date.now() - Number(found[1]) / 1e6; };
      socket.addEventListener('message', look);
      await heard; await Bun.sleep(300);
      socket.removeEventListener('message', look);
      own.push(at || Number.NaN);
    }
    show('terminal speaks by itself', server, own);
  }
  for (const server of servers) { shells.get(server)?.close(); await ask(server, 'POST', '/api/terminal/force-kill', { sessionId: 'rest' }); }
}
if (only.includes('delay')) {
  // A schedule due on the minute, how long after it OpenCode was asked.
  const project = `path_${Buffer.from('/p/project').toString('base64url')}`;
  for (let round = 0; round < 3; round += 1) {
    await Bun.sleep(62_000 - Date.now() % 60_000);
    const due = new Date(Math.ceil(Date.now() / 60_000) * 60_000);
    for (const server of servers) {
      await fetch(server.stub);
      const made = await ask(server, 'PUT', `/api/projects/${project}/scheduled-tasks`, { task: { name: `Rest ${round}`, enabled: true, schedule: { kind: 'once', date: due.toISOString().slice(0, 10), time: due.toISOString().slice(11, 16), timezone: 'UTC' }, execution: { prompt: 'Look around', providerID: 'stub', modelID: 'alpha' } } });
      if (!made.ok) throw new Error(`${server.name} schedule ${made.status} ${await made.text()}`);
    }
    await Bun.sleep(due.getTime() + 12_000 - Date.now());
    for (const server of servers) {
      const log = await (await fetch(server.stub)).json() as { at: number; method: string; path: string }[];
      const first = log.find((row) => row.method === 'POST' && row.path.startsWith('/api/session') && row.at >= due.getTime() - 1000);
      console.log(`schedule\t${server.name}\t${first ? `${first.at - due.getTime()} ms after its minute` : 'never ran'}`);
    }
  }
}
if (only.includes('panels')) {
  const files = seeds(['one', 'two', 'three'].map((id) => ({ id, options: { name: id, service: true, surface: true }, extra: { source: 'path', grants: ['service'] } })));
  const sockets: WebSocket[] = [];
  for (const server of servers) {
    for (const [name, value] of Object.entries(files)) {
      const full = path.join(server.dir, name);
      if (name.endsWith('/')) { mkdirSync(full, { recursive: true }); continue; }
      if (!existsSync(path.dirname(full))) mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, typeof value === 'string' ? value : value.text, { mode: 0o600 });
    }
    writeFileSync(path.join(server.dir, 'tmp/still'), 'yes');
    await ask(server, 'GET', '/api/guests');
    for (const id of ['one', 'two', 'three']) await ask(server, 'PUT', `/api/guests/${id}/capabilities`, { granted: ['service'] });
    for (const id of ['one', 'two', 'three']) { const answer = await ask(server, 'POST', `/api/guests/${id}/service/request`, { method: 'GET', path: '/state' }); if (!answer.ok) throw new Error(`${server.name} ${id} ${answer.status} ${await answer.text()}`); }
    for (const id of ['one', 'two', 'three']) sockets.push(await open(server, `/api/guests/${id}/surface/ws?viewer=rest`));
  }
  await measure('three panels with a still picture and an event stream');
  for (const socket of sockets) socket.close();
}
clearInterval(beat);
for (const socket of streams.values()) socket.close();
process.exit(0);

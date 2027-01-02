import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { Server as BunServer } from 'bun';
import type { Json } from '../model.ts';
import { createFakeDocker } from './daemon.ts';
import { fields, isFields, parsed, rows, text } from './fields.ts';

type Result = { code: number; stdout: string; stderr: string };
type Mount = { Name: string; Destination: string; RW: boolean };
type InspectEntry = { State: { Running: boolean }; Mounts: Mount[]; Config: { Labels: { [name: string]: string } } };
export type Inside = { space: string; method: string; path: string; headers: { [name: string]: string }; body: string };
export type Docker = { port: number; calls: { args: string[]; stdin: string }[]; inside: Inside[]; say(space: string, stream: string, event: Json): void; chats: Map<string, Json[]>; setup: { first: Promise<unknown> | null }; down: { all: boolean; server: boolean; silent: boolean }; cut(): Promise<void>; bind(dir: string): void; stop(): void };

export const dockerTool = (port: number) => `#!/usr/bin/node
const http = require('node:http'); const net = require('node:net'); const { spawn } = require('node:child_process');
const args = process.argv.slice(2);
const ask = (path, body) => new Promise((done, lost) => { const req = http.request({ host: '127.0.0.1', port: ${port}, path, method: 'POST' }, (res) => { let text = ''; res.setEncoding('utf8'); res.on('data', (part) => text += part); res.on('end', () => done(JSON.parse(text))); }); req.on('error', lost); req.end(JSON.stringify(body)); });
const input = () => new Promise((done) => { const parts = []; process.stdin.on('data', (part) => parts.push(part)); process.stdin.on('end', () => done(Buffer.concat(parts).toString('latin1'))); });
(async () => {
  const plan = await ask('/plan', { args });
  if (plan.bridge) {
    const socket = net.connect({ host: '127.0.0.1', port: plan.bridge });
    const leave = (code) => process.stdout.write('', () => process.exit(code));
    socket.on('error', () => leave(1)); socket.on('connect', () => { process.stdin.pipe(socket); socket.pipe(process.stdout, { end: false }); }); socket.on('close', () => leave(0));
    process.stdin.on('error', () => socket.destroy()); process.stdout.on('error', () => socket.destroy());
    return;
  }
  if (plan.run) { spawn('/usr/bin/bwrap', plan.run, { stdio: 'inherit' }).on('exit', (code) => process.exit(code ?? 137)); return; }
  const out = await ask('/answer', { args, stdin: args.includes('--interactive') || args.includes('-i') ? Buffer.from(await input(), 'latin1').toString('utf8') : '' });
  process.stderr.write(out.stderr); process.stdout.write(out.stdout, () => process.exit(out.code));
})().catch((error) => { process.stderr.write(String(error)); process.exit(1); });
`;

const field = (config: string, name: string) => config.split('\n').filter((line) => line.startsWith(`${name} = `)).map((line) => text(parsed(line.slice(name.length + 3))));

const inspectOf = (value: Json | undefined): InspectEntry | undefined => {
  if (value === undefined) return undefined;
  const root = fields(value);
  const state = fields(root.State);
  const config = fields(root.Config);
  const labels: { [name: string]: string } = {};
  for (const [name, label] of Object.entries(fields(config.Labels))) labels[name] = text(label);
  const mounts = rows(root.Mounts).map((mount) => {
    const item = fields(mount);
    return { Name: text(item.Name), Destination: text(item.Destination), RW: item.RW === true };
  });
  return { State: { Running: state.Running === true }, Mounts: mounts, Config: { Labels: labels } };
};

export async function startDocker(): Promise<Docker> {
  const fake = createFakeDocker({ start: new Date() });
  const calls: Docker['calls'] = [];
  const inside: Inside[] = [];
  const chats: Docker['chats'] = new Map();
  const down = { all: false, server: false, silent: false };
  const setup: Docker['setup'] = { first: null };
  const servers = new Map<string, BunServer<unknown>>();
  const listeners = new Map<string, Set<ReadableStreamDefaultController<Uint8Array>>>();
  let dir = '';
  const entry = async (name: string) => inspectOf(rows(parsed((await fake.runCommand('docker', ['inspect', '--type', 'container', name])).stdout || '[]'))[0]);
  const space = (id: string) => {
    let server = servers.get(id);
    if (server) return server;
    const rows = () => chats.get(id) ?? [{ id: `ses_inside_${servers.size + 1}`, title: 'Inside', location: { directory: `/spaces/${id}/app` }, time: { created: 1700000000000, updated: 1700000000000 } }];
    chats.set(id, rows());
    server = Bun.serve({
      hostname: '127.0.0.1', port: 0, idleTimeout: 0,
      async fetch(request, own) {
        const url = new URL(request.url);
        const headers = Object.fromEntries(request.headers.entries());
        inside.push({ space: id, method: request.method, path: url.pathname + url.search, headers, body: request.method === 'GET' ? '' : await request.text() });
        if (headers.upgrade === 'websocket') return own.upgrade(request, { data: undefined }) ? undefined : new Response('no', { status: 400 });
        if (url.pathname === '/api/event' || url.pathname === '/api/openchamber/events' || url.pathname === '/stream') {
          const key = `${id} ${url.pathname}`;
          let mine: ReadableStreamDefaultController<Uint8Array>;
          const beat = setInterval(() => { if (!down.silent) try { mine.enqueue(new TextEncoder().encode(': beat\n\n')); } catch { clearInterval(beat); } }, 5000);
          return new Response(new ReadableStream<Uint8Array>({
            start(controller) { mine = controller; listeners.set(key, (listeners.get(key) ?? new Set()).add(controller)); controller.enqueue(new TextEncoder().encode(': hello\n\n')); },
            cancel() { clearInterval(beat); listeners.get(key)?.delete(mine); },
          }), { headers: { 'content-type': 'text/event-stream' } });
        }
        if (url.pathname === '/api/session' && request.method === 'GET') return Response.json({ data: rows(), cursor: {} });
        if (url.pathname === '/api/sessions/status') return Response.json({ sessions: {}, serverTime: 1700000000000 });
        if (url.pathname === '/api/config/reload') return Response.json({ success: true, requiresReload: true });
        const chat = /^\/api\/(experimental\/)?session\/([^/]+)(\/message|\/export)?$/.exec(url.pathname);
        const row = rows().filter(isFields).find((item) => item.id === chat?.[2]);
        if (chat && row && request.method === 'GET') {
          const reply = { id: 'msg_inside', type: 'assistant', finish: 'stop', content: [{ type: 'text', text: 'Inside it is **done**.' }], time: { created: 1700000000001 } };
          if (chat[3] === '/message') return Response.json({ data: [reply], cursor: {} });
          return Response.json({ data: chat[3] ? { info: row, messages: [reply], location: row.location } : row });
        }
        if (url.pathname === '/api/echo/missing') return Response.json({ error: 'Nothing here' }, { status: 404, headers: { 'x-inside': 'yes' } });
        if (url.pathname === '/api/echo/large') return new Response('x'.repeat(300_000), { headers: { 'content-type': 'text/plain' } });
        return Response.json({ inside: `${request.method} ${url.pathname}${url.search}` }, { headers: { 'x-inside': 'yes', 'set-cookie': 'inside=1' } });
      },
      websocket: { open(socket) { socket.send('hello from inside'); }, message(socket, text) { socket.send(`inside heard ${String(text)}`); if (text === 'bye') socket.close(4001, 'left'); } },
    });
    servers.set(id, server);
    return server;
  };
  const plan = async (args: string[]) => {
    if (args[0] !== 'exec' || down.all) return {};
    const at = args.indexOf('--user');
    const name = args[at + 2] ?? ''; const argv = args.slice(at + 3);
    const own = await entry(name);
    if (!own?.State.Running || own.Config.Labels['openchamber.space.role'] === 'gatekeeper') return {};
    if (argv[0] === '/usr/local/bin/node') return down.server ? { bridge: 1 } : { bridge: space(own.Config.Labels['openchamber.space.id'] ?? name).port };
    if (argv[0] === '/usr/bin/curl') return {};
    if (argv.join(' ').includes('.openchamber-space/token')) return {};
    const binds = own.Mounts.flatMap((mount) => { const folder = path.join(dir, 'volumes', mount.Name); mkdirSync(folder, { recursive: true }); return [mount.RW ? '--bind' : '--ro-bind', `/p/volumes/${mount.Name}`, mount.Destination]; });
    // The first setup command starts when the scene lets it, so its answer never races a busy machine.
    if (/^sleep (2;|1; echo again)/.test(argv.at(-1) ?? '')) await setup.first;
    return { run: ['--unshare-user', '--uid', '1000', '--gid', '1000', '--ro-bind', '/usr', '/usr', ...['bin', 'sbin', 'lib', 'lib64'].flatMap((part) => ['--symlink', `usr/${part}`, `/${part}`]),
      '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp', ...binds, '--clearenv', '--setenv', 'HOME', '/home/space', '--setenv', 'PATH', '/usr/local/bin:/usr/bin:/bin', ...argv] };
  };
  const answer = async (args: string[], stdin: string): Promise<Result> => {
    if (down.all) return { code: 1, stdout: '', stderr: 'Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?' };
    if (args[0] === 'pull') await Bun.sleep(1500);
    if (args[0] === 'version') return { code: 0, stdout: JSON.stringify({ Client: { Version: '28.0.0' }, Server: { Version: '28.0.0', ApiVersion: '1.48', Os: 'linux', Arch: 'amd64', Platform: { Name: 'Docker Engine' } } }), stderr: '' };
    if (args[0] === 'info' && args.join(' ').includes('SecurityOptions')) return { code: 0, stdout: '["name=seccomp,profile=builtin","name=cgroupns"]', stderr: '' };
    if (args[0] === 'exec' && args.includes('/usr/bin/curl')) {
      const own = await entry(args[args.indexOf('--user') + 2] ?? '');
      const url = new URL(field(stdin, 'url')[0] ?? 'http://x/');
      if (own && own.Config.Labels['openchamber.space.role'] !== 'gatekeeper' && own.State.Running && url.pathname !== '/health') {
        if (down.server) return { code: 7, stdout: '', stderr: 'curl: (7) Failed to connect' };
        const headers = new Headers();
        for (const line of field(stdin, 'header')) { const cut = line.indexOf(':'); if (cut > 0 && line.slice(cut + 1).trim()) headers.set(line.slice(0, cut), line.slice(cut + 1).trim()); }
        const body = field(stdin, 'data-raw')[0];
        const init: RequestInit = { method: field(stdin, 'request')[0] ?? 'GET', headers };
        if (body !== undefined) init.body = body;
        const reply = await fetch(`http://127.0.0.1:${space(own.Config.Labels['openchamber.space.id'] ?? '').port}${url.pathname}${url.search}`, init);
        const lines = [`HTTP/1.1 ${reply.status} OK`]; reply.headers.forEach((value, name) => lines.push(`${name}: ${value}`));
        return { code: 0, stdout: `${lines.join('\r\n')}\r\n\r\n${await reply.text()}`, stderr: '' };
      }
    }
    if (args[0] === 'stop' || args[0] === 'rm') {
      const own = await entry(args[args.length - 1] ?? '');
      const id = own?.Config.Labels['openchamber.space.id'] ?? '';
      if (own && own.Config.Labels['openchamber.space.role'] !== 'gatekeeper') { await servers.get(id)?.stop(true); servers.delete(id); }
    }
    return fake.runCommand('docker', args, { stdin }).catch((error): Result => ({ code: 1, stdout: '', stderr: String(error) }));
  };
  const host = Bun.serve({
    hostname: '127.0.0.1', port: 0, idleTimeout: 0,
    async fetch(request) {
      const body = fields(parsed(await request.text()));
      const args = rows(body.args).map(text);
      const stdin = body.stdin === undefined ? '' : text(body.stdin);
      if (new URL(request.url).pathname === '/plan') { const found = await plan(args); if (Object.keys(found).length) calls.push({ args, stdin: '' }); return Response.json(found); }
      calls.push({ args, stdin });
      const said = await answer(args, stdin);
      if (process.env.DOCKER_DEBUG) console.error(JSON.stringify(args).slice(0, 300), said.code, said.stderr.slice(0, 200), said.stdout.slice(0, 200));
      return Response.json(said);
    },
  });
  const cut = async () => { const all = [...servers.values()]; servers.clear(); listeners.clear(); for (const one of all) await one.stop(true); };
  return { port: host.port ?? 0, cut, calls, inside, chats, setup, down, bind(value) { dir = value; },
    say(id, stream, event) { for (const one of listeners.get(`${id} ${stream}`) ?? []) one.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`)); },
    stop() { void host.stop(true); for (const one of servers.values()) void one.stop(true); } };
}

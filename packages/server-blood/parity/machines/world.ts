import { clockEnv, clockMount } from '../clock.ts';
import { spawn, type Subprocess } from 'bun';
import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { homedir } from 'node:os';
import type { Json } from '../model.ts';
import { startStub } from '../stub.ts';
import { IDENTITY, ordinaryFolders, PASSWORD, seedFiles } from '../fixtures.ts';
import { count, fields, parsedFile, text } from './fields.ts';

process.umask(0o077);
const here = path.dirname(import.meta.dir);
// Below the ports a system hands out by itself, or a connection of the stand takes the port before its server does.
export const freePort = async (): Promise<number> => {
  const port = 20000 + Math.floor(Math.random() * 12000);
  const free = await new Promise<boolean>((done) => {
    const probe = net.createServer().once('error', () => done(false)).listen(port, '127.0.0.1', () => probe.close(() => done(true)));
  });
  return free ? port : freePort();
};

type Jwk = { kty: string; crv: string; x: string; y: string; d?: string };
type Identity = { signingKey: { privateJwk: Jwk; publicJwk: Jwk }; encryptionKey: { privateJwk: Jwk; publicJwk: Jwk } };
const jwkOf = (value: { kty?: string; crv?: string; x?: string; y?: string; d?: string }): Jwk => {
  const jwk: Jwk = { kty: text(value.kty), x: text(value.x), y: text(value.y), crv: text(value.crv) };
  if (value.d !== undefined) jwk.d = text(value.d);
  return jwk;
};
const pair = () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return { privateJwk: jwkOf(privateKey.export({ format: 'jwk' })), publicJwk: jwkOf(publicKey.export({ format: 'jwk' })) };
};
export const serverIdOf = (identity: Identity) => {
  const { crv, kty, x, y } = identity.signingKey.publicJwk;
  return createHash('sha256').update(JSON.stringify({ crv, kty, x, y })).digest('base64url');
};
export const hubIdentity: Identity = IDENTITY;
export const peerIdentity: Identity = { signingKey: pair(), encryptionKey: pair() };

export type Passed = { method: string; path: string; headers: Record<string, string>; body: string; status: number };
export type DoorMode = 'open' | 'closed' | 'silent' | 'other server' | 'old server' | 'refusing' | 'not openchamber';
export async function startDoor(target: () => number) {
  const log: Passed[] = [];
  const sockets = new Set<net.Socket>();
  let mode: DoorMode = 'open';
  let broken = { part: '', left: 0 };
  const answers = new Map<string, { status: number; type: string; body: string }>();
  const server = net.createServer((socket) => {
    if (mode === 'closed') { socket.destroy(); return; }
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    let held = Buffer.alloc(0);
    const read = (chunk: Buffer) => {
      held = Buffer.concat([held, chunk]);
      const end = held.indexOf('\r\n\r\n');
      if (end < 0) return;
      const [first = '', ...rows] = held.subarray(0, end).toString('latin1').split('\r\n');
      const headers: Record<string, string> = {};
      for (const row of rows) { const cut = row.indexOf(':'); headers[row.slice(0, cut).toLowerCase()] = row.slice(cut + 1).trim(); }
      const size = Number(headers['content-length'] ?? 0);
      if (held.length < end + 4 + size) return;
      socket.off('data', read);
      const upgrade = headers.upgrade !== undefined;
      const body = held.subarray(end + 4, end + 4 + size);
      const [method = '', path = ''] = first.split(' ');
      const entry: Passed = { method: upgrade ? 'WS' : method, path, headers, body: body.toString('utf8'), status: 0 };
      log.push(entry);
      const answer = (status: number, value: unknown) => {
        entry.status = status;
        const text = JSON.stringify(value);
        socket.end(`HTTP/1.1 ${status} Answer\r\ncontent-type: application/json\r\ncontent-length: ${Buffer.byteLength(text)}\r\nconnection: close\r\n\r\n${text}`);
      };
      const at = path.split('?')[0];
      const own = answers.get(path.split('?')[0] ?? '');
      if (own && !upgrade) { entry.status = own.status; socket.end(`HTTP/1.1 ${own.status} Answer\r\ncontent-type: ${own.type}\r\ncontent-length: ${Buffer.byteLength(own.body)}\r\nconnection: close\r\n\r\n${own.body}`); return; }
      if (broken.part && path.includes(broken.part) && broken.left > 0) broken.left -= 1;
      if (broken.part && broken.left === 0) { socket.destroy(); return; }
      if (mode === 'silent') return;
      if (mode === 'not openchamber') { answer(200, { hello: 'world' }); return; }
      if (mode === 'other server' && at === '/health') { answer(200, { serverId: 'x'.repeat(43), openchamberVersion: '9.9.9' }); return; }
      if (mode === 'old server' && at === '/api/openchamber/node/status') { answer(404, { error: 'Not found' }); return; }
      if (mode === 'refusing' && at !== '/health') { answer(401, { error: 'Authentication required' }); return; }
      const kept = rows.filter((row) => upgrade || !/^connection:/i.test(row));
      if (!upgrade) kept.push('Connection: close');
      const onward = net.connect(target(), '127.0.0.1', () => {
        onward.write(`${first}\r\n${kept.join('\r\n')}\r\n\r\n`, 'latin1');
        onward.write(held.subarray(end + 4));
        if (upgrade) socket.pipe(onward);
      });
      onward.once('data', (reply: Buffer) => { entry.status = Number(reply.toString('latin1', 9, 12)); });
      onward.pipe(socket);
      onward.on('error', () => socket.destroy());
      socket.on('close', () => onward.destroy());
    };
    socket.on('data', read);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const port = count(fields(server.address()).port);
  return {
    port, url: `http://127.0.0.1:${port}`, log, answers,
    cut(part: string, left: number) { broken = { part, left }; },
    set(next: DoorMode) { mode = next; for (const socket of sockets) socket.destroy(); },
    stop() { for (const socket of sockets) socket.destroy(); server.close(); },
  };
}
export type Door = Awaited<ReturnType<typeof startDoor>>;

type Leg = { role: string; server: string; id: string };
export async function startRelay() {
  const port = await freePort();
  type Room = { control: Bun.ServerWebSocket<Leg> | null; clients: Map<string, { socket: Bun.ServerWebSocket<Leg>; host: Bun.ServerWebSocket<Leg> | null; waiting: (string | Buffer)[] }> };
  let rooms = new Map<string, Room>();
  const log: { role: string; params: string[] }[] = [];
  let bytes = 0;
  let plain = '';
  const room = (id: string) => { let found = rooms.get(id); if (!found) { found = { control: null, clients: new Map() }; rooms.set(id, found); } return found; };
  const start = () => Bun.serve<Leg>({
    hostname: '127.0.0.1', port, idleTimeout: 0,
    fetch(request, server) {
      const url = new URL(request.url);
      const role = url.searchParams.get('role') ?? '';
      log.push({ role, params: [...url.searchParams.keys()].sort() });
      const id = role === 'client' ? randomBytes(9).toString('hex') : url.searchParams.get('connectionId') ?? '';
      return server.upgrade(request, { data: { role, server: url.searchParams.get('serverId') ?? '', id } }) ? undefined : new Response('relay', { status: 426 });
    },
    websocket: {
      maxPayloadLength: 64 * 1024 * 1024,
      open(socket) {
        const at = room(socket.data.server);
        if (socket.data.role === 'host-control') {
          at.control?.close(4000, 'replaced');
          at.control = socket;
          socket.send(JSON.stringify({ type: 'sync', connectionIds: [...at.clients.keys()] }));
        } else if (socket.data.role === 'client') {
          at.clients.set(socket.data.id, { socket, host: null, waiting: [] });
          at.control?.send(JSON.stringify({ type: 'connected', connectionId: socket.data.id }));
        } else {
          const client = at.clients.get(socket.data.id);
          if (!client) { socket.close(1001); return; }
          client.host = socket;
          for (const frame of client.waiting.splice(0)) socket.send(frame);
        }
      },
      message(socket, data) {
        const client = room(socket.data.server).clients.get(socket.data.id);
        bytes += data.length;
        if (plain.length < 200_000) plain += data.toString();
        if (!client) return;
        if (socket.data.role === 'client') { if (client.host) client.host.send(data); else client.waiting.push(data); } else client.socket.send(data);
      },
      close(socket) {
        const at = room(socket.data.server);
        if (socket.data.role === 'host-control') { if (at.control === socket) at.control = null; return; }
        const client = at.clients.get(socket.data.id);
        if (socket.data.role === 'client') { at.clients.delete(socket.data.id); client?.host?.send(JSON.stringify({ type: 'relay-retire', code: 1001, reason: 'Client disconnected' })); } else client?.socket.close(1001);
      },
    },
  });
  let server: Bun.Server<Leg> | null = start();
  return {
    url: `ws://127.0.0.1:${port}/ws`, port, log,
    hosts: () => [...rooms].filter(([, at]) => at.control).map(([id]) => id),
    clients: () => [...rooms.values()].reduce((sum, at) => sum + at.clients.size, 0),
    seen: () => ({ bytes, plain }),
    down() { server?.stop(true); server = null; rooms = new Map(); },
    up() { server ??= start(); },
    stop() { server?.stop(true); server = null; },
  };
}
export type Relay = Awaited<ReturnType<typeof startRelay>>;

let gitUrl = '';
export function startGit() {
  if (gitUrl) return gitUrl;
  const at = path.join(root, 'git');
  const env = { PATH: '/usr/bin:/bin', HOME: at, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@b', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@b', GIT_AUTHOR_DATE: '2024-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2024-01-01T00:00:00Z' };
  const git = (...args: string[]) => execFileSync('git', args, { env, cwd: at });
  mkdirSync(path.join(at, 'work/src'), { recursive: true });
  for (const [name, text] of Object.entries({ '.gitignore': '.env\n*.local\n', 'src/a.txt': 'one\n' })) writeFileSync(path.join(at, 'work', name), text);
  git('-C', 'work', 'init', '-q', '-b', 'main');
  git('-C', 'work', 'add', '.');
  git('-C', 'work', 'commit', '-qm', 'one');
  git('clone', '-q', '--bare', 'work', 'files/Acme/App.git');
  git('-C', 'files/Acme/App.git', 'update-server-info');
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(request) {
    const file = Bun.file(path.join(at, 'files', new URL(request.url).pathname));
    return await file.exists() ? new Response(file) : new Response('Not found', { status: 404 });
  } });
  stops.push(() => void server.stop(true));
  gitUrl = `http://127.0.0.1:${server.port}`;
  return gitUrl;
}

export type Server = { name: string; kind: 'old' | 'blood'; url: string; port: number; cookie: string; serverId: string; dir: string; stub: ReturnType<typeof startStub>; child: Subprocess; env: Record<string, string>;
  again: (signal: NodeJS.Signals, down?: () => Promise<void>) => Promise<void> };
const children: Subprocess[] = [];
const started = new Map<string, Options>();
export const startNew = (like: Server) => {
  const options = started.get(like.name);
  if (!options) throw new Error(`No options for ${like.name}`);
  return startServer(`${like.name}-new`, like.kind,
    { ...options, seed: (data) => rmSync(path.join(data, 'relay-identity.json')) });
};
const stops: (() => void)[] = [];
const root = mkdtempSync(path.join(existsSync('/dev/shm') ? '/dev/shm' : homedir(), 'parity-machines-'));
process.on('exit', () => rmSync(root, { recursive: true, force: true }));
for (const [signal, code] of [['SIGHUP', 129], ['SIGINT', 130], ['SIGTERM', 143]] as const) process.on(signal, () => process.exit(code));
export const standRoot = root;

const tool = (name: string) => `#!/bin/bash
line=$(printf '%s\\037' "$@")
input=
if [[ ${name} == docker && " $* " == *" -i "* || " $* " == *" load "* ]]; then input=$(head -c 65536 | base64 -w0); fi
n=$(date +%s%N)
printf '%s\\036%s\\036%s\\n' "$n" "$line" "$input" >> /p/calls/${name}
if [[ -x /p/answers/${name} ]]; then exec /p/answers/${name} "$@"; fi
echo "${name}: not available in this stand" >&2
exit 1
`;

type StubAnswer = Json | ((method: string, path: string, body: string) => Response | undefined);
type Options = { old: string; blood: string; identity: Identity; real?: boolean; extra?: Record<string, string>; seed?: (data: string) => void; password?: string; tools?: Record<string, string>; answers?: Record<string, StubAnswer>; keep?: boolean; binds?: string[]; at?: number };
const endOpenCode = (dir: string) => { try { process.kill(count(fields(parsedFile(path.join(dir, 'tmp/opencode-env.json'))).pid), 'SIGKILL'); } catch {} };
export async function startServer(name: string, kind: 'old' | 'blood', options: Options): Promise<Server> {
  const { old, blood, identity, extra = {}, real = false, seed, password = PASSWORD, tools = {}, answers = {}, keep = false, binds = [], at } = options;
  started.set(name, options);
  const dir = path.join(root, name);
  for (const part of ['home', 'data', 'project', 'tmp', 'tools', 'calls', 'answers']) mkdirSync(path.join(dir, part), { recursive: true });
  writeFileSync(path.join(dir, 'project/opencode.json'), '{}');
  const project = `path_${Buffer.from('/p/project').toString('base64url')}`;
  const files = { ...seedFiles(password), 'relay-identity.json': JSON.stringify(identity, null, 2),
    'settings.json': JSON.stringify({ projects: [{ id: project, path: '/p/project', label: 'Lab', addedAt: 1700000000000 }], activeProjectId: project, lastDirectory: '/p/project' }),
    'remote-clients.json': JSON.stringify({ version: 1, clients: [] }), 'client-pairing-sessions.json': JSON.stringify({ version: 1, sessions: [] }) };
  if (!keep) for (const [file, text] of Object.entries(files)) writeFileSync(path.join(dir, 'data', file), text, { mode: 0o600 });
  for (const program of ['docker', 'ssh']) writeFileSync(path.join(dir, 'tools', program), tool(program), { mode: 0o755 });
  for (const [program, text] of Object.entries(tools)) writeFileSync(path.join(dir, 'answers', program), text, { mode: 0o755 });
  seed?.(path.join(dir, 'data'));
  const checkout = realpathSync(old);
  const version = text(fields(parsedFile(path.join(checkout, 'package.json'))).version);
  const stub = startStub({ '/api/plugin': { location: { directory: '/p/project' }, data: [{ id: 'parity' }] }, ...answers });
  const pulse = setInterval(stub.beat, 8_000);
  stops.push(() => { clearInterval(pulse); stub.stop(); });
  const port = at ?? await freePort();
  const serverId = serverIdOf(identity);
  const env: { [key: string]: string } = {};
  Object.assign(env, { ...clockEnv(),
    PATH: '/p/tools:/usr/local/bin:/usr/bin:/bin', HOME: '/p/home', LANG: 'C.UTF-8', TZ: 'UTC', TMPDIR: '/p/tmp',
    XDG_CONFIG_HOME: '/p/home/.config', XDG_DATA_HOME: '/p/home/.local/share', XDG_CACHE_HOME: '/p/home/.cache', XDG_STATE_HOME: '/p/home/.local/state',
    OPENCHAMBER_DATA_DIR: '/p/data', OPENCHAMBER_SKIP_ONBOARDING: '1', OPENCODE_SKIP_START: 'true', OPENCODE_PORT: String(stub.port),
    OPENCHAMBER_DOCKER: '1', OPENCODE_DISABLE_MODELS_FETCH: '1', OPENCODE_DISABLE_AUTOUPDATE: '1', ...extra,
  });
  const program = (process.env.PARITY_OPENCODE || path.join(homedir(), '.opencode/bin/opencode'));
  if (real) { delete env.OPENCODE_SKIP_START; delete env.OPENCODE_PORT; env.OPENCODE_BINARY = '/oc/opencode'; }
  if (extra.OPENCODE_BINARY) { delete env.OPENCODE_SKIP_START; delete env.OPENCODE_PORT; }
  const kit = path.join(homedir(), '.local/share/openchamber-build/linux-x64-v4/sysroot/usr/lib/x86_64-linux-gnu');
  let command: string[];
  if (kind === 'blood') {
    const place = path.join(root, 'package');
    if (!existsSync(place)) {
      cpSync(path.dirname(realpathSync(blood)), path.join(place, 'libexec'), { recursive: true });
      cpSync(realpathSync(blood), path.join(place, 'libexec/server'));
      mkdirSync(path.join(place, 'dist'));
      writeFileSync(path.join(place, 'dist/index.html'), '<!doctype html><title>parity</title>');
    }
    mkdirSync(path.join(dir, 'data/logs'), { recursive: true });
    command = [path.join(place, 'libexec/server'), '--port', String(port)];
    const local: { [key: string]: string } = {};
    local.LD_LIBRARY_PATH = `${place}/libexec/lib:${kit}`;
    local.OPENCHAMBER_LOCAL_PERSISTENT = '1';
    local.OPENCHAMBER_LOCAL_CLI_UI = '1';
    local.OPENCHAMBER_LOCAL_DICTATION = 'native';
    local.OPENCHAMBER_VERSION = version;
    local.OPENCHAMBER_LOCAL_DIRECTORY = '/p/project';
    local.OPENCHAMBER_LOCAL_TOKEN = randomBytes(32).toString('hex');
    local.OPENCHAMBER_LOCAL_DIST = `${place}/dist`;
    if (real) local.OPENCHAMBER_LOCAL_OPENCODE_DISCOVER = '1';
    local.OPENCHAMBER_LOCAL_UI_PASSWORD = password;
    if (extra.OPENCODE_BINARY) local.OPENCHAMBER_LOCAL_OPENCODE_BINARY = extra.OPENCODE_BINARY;
    Object.assign(env, local);
  } else {
    command = ['/usr/bin/node', path.join(checkout, 'packages/web/build/bin/cli.js'), 'serve', '--foreground', '--host', '127.0.0.1', '--port', String(port)];
    env.OPENCHAMBER_UI_PASSWORD = password;
  }
  ordinaryFolders(dir);
  writeFileSync(path.join(root, 'resolv.conf'), 'nameserver 127.53.0.1\noptions timeout:1 attempts:1\n', { mode: 0o644 });
  writeFileSync(path.join(root, 'nsswitch.conf'), 'passwd: files\ngroup: files\nhosts: files dns\n', { mode: 0o644 });
  const child = spawn(['bwrap', '--die-with-parent', '--tmpfs', '/', '--ro-bind', '/usr', '/usr', '--ro-bind', '/etc', '/etc',
    '--ro-bind', path.join(root, 'resolv.conf'), '/etc/resolv.conf', '--ro-bind', path.join(root, 'nsswitch.conf'), '/etc/nsswitch.conf',
    ...['bin', 'sbin', 'lib', 'lib64'].flatMap((part) => ['--symlink', `usr/${part}`, `/${part}`]), '--dev', '/dev', '--proc', '/proc', '--dir', '/tmp',
    ...clockMount(), '--ro-bind', checkout, checkout, '--ro-bind', here, here, ...(existsSync(kit) ? ['--ro-bind', kit, kit] : []),
    '--ro-bind', root, root, '--bind', dir, '/p', ...(real ? ['--ro-bind', program, '/oc/opencode'] : []), ...binds, '--chdir', '/p/project', '--clearenv',
    ...Object.entries(env).flatMap(([key, value]) => ['--setenv', key, value]), ...command],
  { env: { PATH: process.env.PATH ?? '' }, stdout: Bun.file(path.join(dir, 'log.txt')), stderr: Bun.file(path.join(dir, 'err.txt')) });
  children.push(child);
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 1200 && child.exitCode === null; i += 1) {
    const login = await fetch(`${url}/auth/session`, { method: 'POST', body: JSON.stringify({ password }), headers: { origin: url, 'content-type': 'application/json' } }).catch(() => null);
    if (login?.ok) {
      const server: Server = { name, kind, url, port, serverId, dir, stub, child, env, cookie: login.headers.getSetCookie().map((value) => value.split(';')[0]).join('; '),
        again: async (signal, down) => {
          server.child.kill(signal);
          await server.child.exited;
          endOpenCode(dir);
          await down?.();
          const { again: _, ...next } = await startServer(name, kind, { ...options, keep: true, at: port });
          Object.assign(server, next);
        } };
      return server;
    }
    await Bun.sleep(100);
  }
  throw new Error(`${name} did not start:\n${readFileSync(path.join(dir, 'log.txt'), 'utf8').slice(-3000)}\n${readFileSync(path.join(dir, 'err.txt'), 'utf8').slice(-3000)}`);
}
export const callsOf = (server: Server, program: string): { args: string[]; input: string }[] => {
  const file = path.join(server.dir, 'calls', program);
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => { const [, args = '', input = ''] = line.split('\x1e'); return { args: args.split('\x1f').slice(0, -1), input }; });
};
export const allow = (server: Server, program: string, text: string) => { const file = path.join(server.dir, 'answers', program); writeFileSync(file, text); chmodSync(file, 0o755); };
export async function stopAll() {
  for (const child of children) child.kill('SIGTERM');
  if (process.env.PARITY_KEEP) cpSync(root, process.env.PARITY_KEEP, { recursive: true, filter: (from) => !lstatSync(from).isSocket() && !from.includes('/opencode/worktree') && !from.startsWith(`${root}/package`) });
  await Promise.race([Promise.all(children.map((child) => child.exited)), Bun.sleep(8000)]);
  for (const child of children) child.kill('SIGKILL');
  for (const name of existsSync(root) ? readdirSync(root) : []) endOpenCode(path.join(root, name));
  for (const stop of stops) stop();
  rmSync(root, { recursive: true, force: true });
}

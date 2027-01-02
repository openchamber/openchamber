// Plays one scene on one server in a network of its own, started by the command a person starts.
//   bun devices/play.ts <old|blood> <place> <scene> <out.json>
// `place` is the old checkout or the installed Blood package that run.ts put together. Both servers listen on
// the same port and see the same paths, so their answers need little cleaning.
import { spawn, spawnSync, type Subprocess } from 'bun';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { homedir } from 'node:os';
import path from 'node:path';
import { PASSWORD } from '../fixtures.ts';
import { clockEnv, clockMount } from '../clock.ts';
import { startStub } from '../stub.ts';
import { openWorld } from '../world.ts';
import { calm, sorted } from './calm.ts';
import { LAN, PORT, scenes, type Answer, type Ask, type Role, type Run, type Scene, type Stream } from './scene.ts';
import { bearers, files } from './seed.ts';
import './enterprise.ts';
import './device.ts';
import './relay.ts';
import './access.ts';
import './slow.ts';

process.umask(0o077);
const [kind = '', place = '', wanted = '', out = ''] = process.argv.slice(2);
const scene = scenes.find((item) => item.name === wanted) as Scene;
if (!scene || !out) throw new Error('Usage: play.ts <old|blood> <place> <scene> <out.json>');
const here = path.dirname(import.meta.dir);
const installed = realpathSync(place);
const root = mkdtempSync(path.join(existsSync('/dev/shm') ? '/dev/shm' : homedir(), 'parity-devices-'));
// A stopped run removes its folder too.
process.on('exit', () => rmSync(root, { recursive: true, force: true }));
for (const [signal, code] of [['SIGHUP', 129], ['SIGINT', 130], ['SIGTERM', 143]] as const) process.on(signal, () => process.exit(code));
const kit = path.join(homedir(), '.local/share/openchamber-build/linux-x64-v4/sysroot/usr/lib/x86_64-linux-gnu');
const at = (...parts: string[]) => path.join(root, ...parts);
const notes: [string, unknown][] = [];
const note: Run['note'] = (label, value) => { notes.push([label, value]); };

for (const name of ['p/home', 'p/data', 'p/project', 'p/tmp', 'p/tools', 'etc']) mkdirSync(at(name), { recursive: true });
// A bridge with nothing behind it is a card every kernel here has. Without it each scene about the network would pass empty.
for (const line of [['link', 'add', 'lab0', 'type', 'bridge'], ['addr', 'add', `${LAN}/24`, 'dev', 'lab0'], ['link', 'set', 'lab0', 'up']]) {
  const made = spawnSync(['ip', ...line]);
  if (made.exitCode !== 0) throw new Error(`No network card for the scene: ${made.stderr.toString()}`);
}
const world = await openWorld(1);
const stub = startStub();
// A real OpenCode sends a heartbeat. Silent for twenty seconds, it is taken for dead, and who asks for the chats while a server connects again gets 503.
setInterval(() => stub.beat(), 5000).unref();
const project = `path_${Buffer.from('/p/project').toString('base64url')}`;
const write: Run['file'] = (name, text, mode = 0o600) => { const to = at('p', name); mkdirSync(path.dirname(to), { recursive: true }); writeFileSync(to, text, { mode }); chmodSync(to, mode); };
const first = { projects: [{ id: project, path: '/p/project', label: 'Lab', addedAt: 1700000000000 }], activeProjectId: project, lastDirectory: '/p/project' };
write('data/settings.json', JSON.stringify({ ...first, ...scene.settings }));
write('project/opencode.json', '{}');
for (const [name, text] of Object.entries({ ...files(PASSWORD), ...scene.files })) write(`data/${name}`, text);
write('tools/opencode', readFileSync(path.join(here, 'opencode/program.mjs'), 'utf8'), 0o755);
write('program.json', JSON.stringify({ forward: stub.port }));
write('tools/cloudflared', `#!/bin/bash\n[[ $1 == --version ]] && { echo 'cloudflared version 2026.1.0 (built 2026-01-01)'; exit 0; }\necho 'INF |  https://invented-parity.trycloudflare.com  |' >&2\nexec sleep 3600\n`, 0o755);

// The administrator's file. `null` removes it, a string is written as it is.
const policy: Run['policy'] = (value) => {
  const to = at('etc/policy.json');
  rmSync(to, { recursive: true, force: true });
  if (value !== null) writeFileSync(to, typeof value === 'string' ? value : JSON.stringify(value), { mode: 0o644 });
};
policy(scene.policy ?? null);

let child: Subprocess | undefined;
let began = 0;
const log = () => readFileSync(at('log'), 'utf8').slice(began);
const start: Run['start'] = async (args = scene.args ?? [], env = scene.env ?? {}) => {
  const version = process.env.PARITY_VERSION ?? (JSON.parse(readFileSync(path.join(process.env.OLD_CHECKOUT ?? installed, 'package.json'), 'utf8')) as { version: string }).version;
  // Only what a person's shell holds. Whatever else the server needs, its own command has to give it.
  const all: Record<string, string> = { ...clockEnv(), PATH: '/p/tools:/usr/local/bin:/usr/bin:/bin', HOME: '/p/home', LANG: 'C.UTF-8', TZ: 'UTC', TMPDIR: '/p/tmp',
    OPENCHAMBER_DATA_DIR: '/p/data', OPENCODE_BINARY: '/p/tools/opencode', OPENCHAMBER_UI_PASSWORD: PASSWORD, OPENCHAMBER_SKIP_ONBOARDING: '1', NODE_EXTRA_CA_CERTS: world.ca,
    ...(kind === 'blood' ? { OPENCHAMBER_VERSION: version } : {}), ...env };
  for (const [key, value] of Object.entries(all)) if (value === '') delete all[key];
  const command = kind === 'blood' ? ['/opt/openchamber/bin/openchamber'] : ['/usr/bin/node', path.join(installed, 'packages/web/build/bin/cli.js')];
  const kept = ['passwd', 'group', 'ld.so.cache', 'ld.so.conf', 'ld.so.conf.d', 'alternatives', 'machine-id', 'localtime', 'ssl', 'ca-certificates', 'shells', 'os-release', 'gitconfig', 'mime.types', 'hostname', 'fonts', 'bash.bashrc', 'profile'].map((name) => `/etc/${name}`).filter((name) => existsSync(name));
  writeFileSync(at('nsswitch'), 'passwd: files\ngroup: files\nhosts: files dns\n');
  writeFileSync(at('resolv'), 'nameserver 127.53.0.1\noptions timeout:1 attempts:1\n');
  if (!existsSync(at('log'))) writeFileSync(at('log'), '');
  began = readFileSync(at('log'), 'utf8').length;
  child = spawn(['bwrap', '--die-with-parent', '--unshare-pid', '--unshare-uts', '--hostname', 'parity-lab', '--tmpfs', '/', '--ro-bind', '/usr', '/usr', '--dir', '/etc', ...kept.flatMap((name) => ['--ro-bind', name, name]),
    '--ro-bind', at('nsswitch'), '/etc/nsswitch.conf', '--ro-bind', at('resolv'), '/etc/resolv.conf', ...world.binds(0), '--bind', at('etc'), '/etc/openchamber',
    ...['bin', 'sbin', 'lib', 'lib64'].flatMap((name) => ['--symlink', `usr/${name}`, `/${name}`]), '--dev', '/dev', '--proc', '/proc', '--dir', '/tmp', ...clockMount(), '--ro-bind', here, here,
    ...(kind === 'blood' ? ['--ro-bind', installed, '/opt/openchamber'] : ['--ro-bind', installed, installed]), ...(existsSync(kit) ? ['--ro-bind', kit, kit] : []),
    '--bind', at('p'), '/p', '--chdir', '/p/project', '--clearenv', ...Object.entries(all).flatMap(([key, value]) => ['--setenv', key, value]),
    '/bin/sh', '-c', 'umask 022; exec "$0" "$@" >> /p/log 2>&1', ...command, 'serve', '--foreground', '--port', String(PORT), ...args], { env: { PATH: process.env.PATH }, stdout: 'ignore', stderr: 'inherit' });
  const mine = child;
  // A server told to take one address answers nowhere else.
  const home = [...args, env.OPENCHAMBER_HOST ?? ''].includes(LAN) ? LAN : undefined;
  for (let i = 0; i < 1200 && mine.exitCode === null; i += 1) {
    const ok = await ask({ path: '/health', as: 'none', from: home }).then((answer) => answer.status === 200, () => false);
    if (ok) {
      await login(home);
      // How long OpenCode takes to start is no part of any scene.
      for (let wait = 0; wait < 100 && await ask({ path: '/api/model', from: home }).then((answer) => answer.status === 503, () => false); wait += 1) await Bun.sleep(50);
      stub.log.splice(0);
      return true;
    }
    await Bun.sleep(50);
  }
  return false;
};
spawnSync(['ln', '-s', 'p/log', at('log')]);
writeFileSync(at('p/log'), '');
const stop: Run['stop'] = async () => { const mine = child; child = undefined; if (!mine) return;
  // bwrap would end at once and take the server with it. The server itself gets the signal, as from a service manager.
  let last = [mine.pid];
  for (let next = last; next.length > 0;) { last = next; next = next.flatMap((pid) => spawnSync(['pgrep', '-P', String(pid)]).stdout.toString().split('\n').filter(Boolean).map(Number)).filter((pid) => /bwrap|cli\.js|libexec\/server|openchamber/.test((existsSync(`/proc/${pid}/cmdline`) ? readFileSync(`/proc/${pid}/cmdline`, 'utf8') : '').split('\0').slice(0, 2).join(' '))); }
  // One that refused to start is gone already.
  for (const pid of last) { try { process.kill(pid, 'SIGTERM'); } catch { /* ended by itself */ } } await Promise.race([mine.exited, Bun.sleep(8000)]); mine.kill('SIGKILL'); await mine.exited;
  // Its children may hold the port for a moment longer, and the next start must not take them for the new server.
  for (let i = 0; i < 100 && await ask({ path: '/health', as: 'none' }).then(() => true, () => false); i += 1) await Bun.sleep(50);
};

let cookie = '';
const keys: Record<string, string> = { ...bearers };
const headersOf = (role: Role | undefined, host: string): Record<string, string> => {
  const as = role ?? 'owner';
  const own = { origin: `http://${host}`, 'sec-fetch-site': 'same-origin' };
  if (as === 'none') return {};
  if (as === 'page') return own;
  if (as === 'owner') return { cookie, ...own };
  return { authorization: `Bearer ${keys[as] ?? as}` };
};
const ask = ({ method = 'GET', path: to, as, headers = {}, body, from }: Ask) => new Promise<Answer>((done, fail) => {
  const host = `${from ?? '127.0.0.1'}:${PORT}`;
  const text = body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body);
  const request = http.request({ host: from ?? '127.0.0.1', port: PORT, method, path: to, agent: false,
    headers: { host, ...headersOf(as, host), ...(text === undefined ? {} : { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(text)) }), ...headers } });
  request.setTimeout(20000, () => request.destroy(new Error('no answer in 20 s')));
  request.on('response', (reply) => {
    const parts: Buffer[] = [];
    reply.on('data', (part: Buffer) => parts.push(part));
    reply.on('end', () => done({ status: reply.statusCode ?? 0, headers: reply.headers, body: Buffer.concat(parts).toString() }));
    reply.on('error', fail);
  });
  request.on('error', fail);
  request.end(text);
});
const login = async (from?: string) => {
  const answer = await ask({ method: 'POST', path: '/auth/session', as: 'page', body: { password: PASSWORD }, from });
  cookie = (answer.headers['set-cookie'] ?? []).map((value) => value.split(';')[0] ?? '').filter((value) => value.includes('=')).join('; ');
};
const json = (answer: Answer): unknown => { try { return JSON.parse(answer.body) as unknown; } catch { return answer.body; } };
const step: Run['step'] = async (label, request) => {
  const asked = performance.now();
  const answer = await ask(request).catch((error: Error): Answer => ({ status: 0, headers: {}, body: 'the connection is cut' }));
  if (process.env.SLOW && performance.now() - asked > 700) console.error(`slow ${Math.round(performance.now() - asked)} ${kind} ${label}`);
  const head = Object.fromEntries(['location', 'cache-control', 'access-control-allow-origin', 'retry-after', 'set-cookie'].flatMap((name) => (answer.headers[name] === undefined ? [] : [[name, name === 'retry-after' ? '<seconds>' : calm(String(answer.headers[name]))]])));
  const type = String(answer.headers['content-type'] ?? '').split(';')[0];
  note(label, { status: answer.status, type, ...head, body: sorted(calm(answer.body)) });
  return { ...answer, json: json(answer) as Record<string, unknown> };
};
// An open event stream, or a WebSocket: what it heard and whether the server ended it.
const open: Run['open'] = (to, as, options = {}) => new Promise<Stream>((done) => {
  const heard: string[] = [];
  const stream: Stream = { status: 0, heard, ended: false, close: () => {}, send: () => {} };
  const host = `${options.from ?? '127.0.0.1'}:${PORT}`;
  const socket: Record<string, string> = options.socket ? { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'aW52ZW50ZWQta2V5LTAxMg==' } : { accept: 'text/event-stream' };
  const request = http.request({ host: options.from ?? '127.0.0.1', port: PORT, path: to, agent: false, headers: { host, ...headersOf(as, host), ...socket, ...options.headers } });
  const follow = (body: NodeJS.ReadableStream & { destroy: () => void }) => {
    body.on('data', (part: Buffer) => { heard.push(options.socket ? part.toString('latin1') : part.toString()); });
    for (const name of ['end', 'close', 'error']) body.on(name, () => { stream.ended = true; });
    stream.close = () => body.destroy();
  };
  request.on('response', (reply) => { stream.status = reply.statusCode ?? 0; follow(reply); done(stream); });
  request.on('upgrade', (reply, line, head) => { stream.status = reply.statusCode ?? 0; if (head.length > 0) heard.push(head.toString('latin1')); follow(line);
    stream.send = (text) => { const data = Buffer.from(text); const mask = Buffer.from([1, 2, 3, 4]); line.write(Buffer.concat([Buffer.from(data.length < 126 ? [0x81, 0x80 | data.length] : [0x81, 0xfe, data.length >> 8, data.length & 255]), mask, data.map((byte, i) => byte ^ (mask[i % 4] ?? 0))])); };
    done(stream); });
  request.on('error', () => { stream.ended = true; done(stream); });
  request.end();
});
const until: Run['until'] = async (check, seconds = 10) => { const end = performance.now() + seconds * 1000; while (performance.now() < end) { if (await check()) return true; await Bun.sleep(50); } return false; };
const run: Run = { kind: kind as Run['kind'], note, step, ask, open, until, policy, start, stop, file: write, keys, cookie: () => cookie,
  exit: async () => { const code = await Promise.race([child?.exited, Bun.sleep(8000).then(() => null)]); return code ?? null; },
  rights: (name, folders, plain) => { const walk = (one: string): void => { const folder = statSync(one).isDirectory(); chmodSync(one, folder ? folders : plain); if (folder) for (const item of readdirSync(one)) walk(path.join(one, item)); }; walk(at('p', name)); },
  seen: (name) => { try { return readFileSync(at('p', name), 'utf8'); } catch { return ''; } },
  gone: (name) => rmSync(at('p', name), { force: true, recursive: true }),
  say: (events) => stub.send(events), core: () => stub.log.splice(0), scene: (next) => stub.scene(next), log,
  outside: async () => (await (await fetch(world.control(0))).json()) as Awaited<ReturnType<Run['outside']>>,
  answers: async (next) => { await fetch(world.control(0), { method: 'PUT', body: JSON.stringify(next) }); } };
let failure = '';
try {
  if (scene.start !== false) { if (!await start()) throw new Error(`The server did not start:\n${log().slice(-3000)}`); }
  await scene.steps(run);
} catch (error) { failure = error instanceof Error ? error.stack ?? error.message : String(error); }
if (process.env.KEEP_LOG) writeFileSync(`${out}.log`, existsSync(at('log')) ? readFileSync(at('log'), 'utf8') : '');
await stop();
stub.stop();
world.stop();
rmSync(root, { recursive: true, force: true });
writeFileSync(out, JSON.stringify({ scene: scene.name, failure, notes }));
process.exit(0);

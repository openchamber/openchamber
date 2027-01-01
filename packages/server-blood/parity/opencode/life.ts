// Starts, breaks and restarts the OpenCode program under both servers and compares what each of them did.
//   bun opencode/life.ts <old checkout> <server binary> <out.json> [--only <regexp>]
import { spawn } from 'bun';
import { randomBytes } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import path from 'node:path';
import { PASSWORD, seedFiles, SERVER_ID } from '../fixtures.ts';

const [checkout = '', binary = '', out = '', ...rest] = process.argv.slice(2);
if (!out) throw new Error('Usage: life.ts <old checkout> <server binary> <out.json> [--only <regexp>]');
process.umask(0o077);
const only = new RegExp(rest[0] === '--only' ? rest[1] ?? '.' : '.');
const old = realpathSync(checkout);
const root = mkdtempSync(path.join(existsSync('/dev/shm') ? '/dev/shm' : homedir(), 'parity-life-'));
const kit = path.join(homedir(), '.local/share/openchamber-build/linux-x64-v3/sysroot/usr/lib/x86_64-linux-gnu');
for (const [name, text] of Object.entries({ 'resolv.conf': '', 'nsswitch.conf': 'passwd: files\ngroup: files\nhosts: files\n' })) writeFileSync(path.join(root, name), text, { mode: 0o644 });
const freePort = () => new Promise<number>((done) => {
  const probe = createServer().listen(0, '127.0.0.1', () => { const at = probe.address(); probe.close(() => done(typeof at === 'object' && at ? at.port : 0)); });
});
type Plan = { version?: string; exit?: number; upgrade?: number; silent?: boolean; sick?: boolean; mute?: boolean };
type Life = { name: string; plan?: Plan; settings?: Record<string, unknown>; env?: Record<string, string>; project?: Record<string, string>; absent?: boolean; service?: string; steps: (run: Run) => Promise<void> };
type Row = { name: string; pid: number; args: string[]; env: Record<string, string | null>; secret: boolean; path: string };
type Run = {
  note: (label: string, value: unknown) => void; get: (at: string) => Promise<[number, unknown]>; post: (at: string, body?: unknown) => Promise<[number, unknown]>;
  put: (at: string, body: unknown) => Promise<[number, unknown]>; plan: (plan: Plan) => void; started: () => Row[]; until: (done: () => Promise<boolean> | boolean, seconds?: number) => Promise<boolean>;
  file: (name: string, text: string, mode?: number) => void; kill: () => void; health: () => Promise<unknown>; seen: (name: string) => string; managed: () => unknown; up: () => Promise<boolean>;
};
const brief = (rows: Row[]) => rows.map(({ name, args, env, secret, path: search }) => ({ name, args, env, secret: secret && args[0] !== 'upgrade', tools: search.split(':').includes('/p/tools') }));
const resolution = async (run: Run) => { const [status, body] = await run.get('/api/config/opencode-resolution'); return [status, body]; };
const first = async (run: Run) => {
  run.note('running', await run.until(run.up));
  run.note('health', await run.health());
  run.note('started', brief(run.started()));
  run.note('resolution', await resolution(run));
  run.note('version', await run.get('/api/opencode/version'));
};
const failed = async (run: Run) => {
  await run.until(async () => Boolean((await run.health() as Record<string, unknown>).lastOpenCodeError));
  run.note('health', await run.health());
  run.note('answer', await run.get('/api/opencode/health'));
  run.note('version', await run.get('/api/opencode/version'));
  run.note('compatibility', await run.get('/api/opencode/compatibility'));
  run.note('resolution', await resolution(run));
};
const care = async (run: Run) => {
  run.note('compatibility', await run.get('/api/opencode/compatibility'));
  run.note('upgrade status', await run.get('/api/opencode/upgrade-status'));
  run.note('install', await run.post('/api/opencode/install-v2'));
  run.note('upgrade', await run.post('/api/opencode/upgrade'));
  run.note('programs run', brief(run.started()));
};
const lives: Life[] = [
  { name: 'found on the PATH', steps: async (run) => {
    await first(run);
    run.note('reload', await run.post('/api/config/reload'));
    run.note('after', [run.started().length, await run.health()]);
    const before = run.started().length;
    run.kill();
    run.note('killed', await run.until(async () => run.started().length > before && await run.up(), 30));
    run.note('last', await run.health());
    run.note('managed config', run.managed());
    await care(run);
    run.plan({ upgrade: 3 });
    run.note('upgrade fails', await run.post('/api/opencode/upgrade'));
  } },
  { name: 'hangs', env: { OPENCHAMBER_OPENCODE_HEALTH_INTERVAL_MS: '400', OPENCHAMBER_OPENCODE_HEALTH_CONSECUTIVE_FAILURES: '3', OPENCHAMBER_OPENCODE_HEALTH_TIMEOUT_MS: '300' }, steps: async (run) => {
    run.note('running', await run.until(run.up));
    await Bun.sleep(1500);
    const before = run.started().length;
    run.plan({ sick: true });
    run.note('waits', before);
    await run.until(() => run.started().length > before, 20);
    run.plan({});
    run.note('replaced', await run.until(async () => run.started().length > before && await run.up(), 40));
  } },
  { name: 'shared service starts', settings: { useGlobalOpenCodeService: true }, steps: async (run) => {
    await first(run);
    await care(run);
    run.note('reload', await run.post('/api/config/reload'));
    run.note('off', (await run.put('/api/config/settings', { useGlobalOpenCodeService: false }))[0]);
    run.note('reload off', await run.post('/api/config/reload'));
    run.note('health off', await run.health());
    run.note('started off', brief(run.started()));
    run.note('on', (await run.put('/api/config/settings', { useGlobalOpenCodeService: true }))[0]);
    run.note('reload on', await run.post('/api/config/reload'));
    run.note('health on', await run.health());
    run.note('started on', run.started().length);
  } },
  { name: 'shared service is older', service: '2.5.0', settings: { useGlobalOpenCodeService: true }, steps: async (run) => { await first(run); run.note('handoff', run.seen('handoff.log')); } },
  { name: 'shared service is newer', service: '2.9.0', settings: { useGlobalOpenCodeService: true }, steps: first },
  { name: 'shared service is unsupported', service: '2.1.0', plan: { version: '2.1.0' }, settings: { useGlobalOpenCodeService: true }, steps: failed },
  { name: 'shared service is kept apart', service: '2.9.0', steps: first },
  { name: 'shared service breaks', plan: { exit: 4 }, settings: { useGlobalOpenCodeService: true }, steps: failed },
  { name: 'shared service without a program', absent: true, settings: { useGlobalOpenCodeService: true }, steps: failed },
  { name: 'environment names it', env: { OPENCODE_PATH: '"/p/other/mine"' }, steps: first },
  { name: 'environment names a missing one', env: { OPENCODE_BINARY: '/p/none' }, steps: first },
  { name: 'setting names a file', settings: { opencodeBinary: '/p/other/mine' }, steps: first },
  { name: 'setting names a folder in quotes', settings: { opencodeBinary: '"/p/folder"' }, steps: first },
  { name: 'setting names the home', settings: { opencodeBinary: '~/own/opencode' }, steps: first },
  { name: 'setting names nothing', settings: { opencodeBinary: '/p/none' }, steps: async (run) => {
    await failed(run);
    run.note('reload', await run.post('/api/config/reload'));
    await Bun.sleep(7000);
    run.note('no retry', run.started().length);
    run.note('saved', (await run.put('/api/config/settings', { opencodeBinary: '/p/other/mine' }))[0]);
    run.note('reload good', await run.post('/api/config/reload'));
    run.note('started', brief(run.started()));
    run.note('health', await run.health());
    run.note('resolution', await resolution(run));
    run.note('saved empty', (await run.put('/api/config/settings', { opencodeBinary: '' }))[0]);
    run.note('reload empty', await run.post('/api/config/reload'));
    run.note('started empty', brief(run.started()));
    run.note('resolution empty', await resolution(run));
    run.note('saved bad', (await run.put('/api/config/settings', { opencodeBinary: '/p/plain' }))[0]);
    run.note('reload bad', await run.post('/api/config/reload'));
    run.note('health bad', await run.health());
  } },
  { name: 'setting names an empty folder', settings: { opencodeBinary: '/p/data' }, steps: failed },
  { name: 'setting names a plain file', settings: { opencodeBinary: '/p/plain' }, steps: failed },
  { name: 'too old', plan: { version: '1.4.0' }, steps: async (run) => { await failed(run); await Bun.sleep(7000); run.note('tries', run.started().length); } },
  { name: 'older than the minimum', plan: { version: '2.2.3' }, steps: failed },
  { name: 'exits at once and recovers', plan: { exit: 4 }, steps: async (run) => {
    await failed(run);
    run.plan({});
    run.note('recovered', await run.until(run.up, 40));
    run.note('last', await run.health());
  } },
  { name: 'no program', absent: true, steps: async (run) => {
    await failed(run);
    run.note('reload', await run.post('/api/config/reload'));
    run.file('home/.opencode/bin/opencode', readFileSync(path.join(import.meta.dir, 'program.mjs'), 'utf8'), 0o755);
    run.note('found later', await run.until(run.up, 60));
    run.note('resolution later', await resolution(run));
  } },
  { name: 'bun program', env: { OPENCODE_BINARY: '/p/other/bunny' }, steps: async (run) => { run.note('resolution', await resolution(run)); } },
  { name: 'untrusted project', project: { 'opencode.json': JSON.stringify({ mcp: { servers: { one: { type: 'local', command: ['true'] } } } }) }, steps: first },
];

async function play(kind: 'old' | 'blood', life: Life): Promise<Record<string, unknown>> {
  const dir = path.join(root, `${kind}-${life.name.replaceAll(' ', '-')}`);
  for (const part of ['home/own', 'data', 'project', 'tmp', 'tools', 'other', 'folder']) mkdirSync(path.join(dir, part), { recursive: true });
  const program = readFileSync(path.join(import.meta.dir, 'program.mjs'), 'utf8');
  const file = (name: string, text: string, mode = 0o600) => { mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); writeFileSync(path.join(dir, name), text); chmodSync(path.join(dir, name), mode); };
  if (!life.absent) file('tools/opencode', program, 0o755);
  for (const name of ['other/mine', 'folder/opencode', 'home/own/opencode']) file(name, program, 0o755);
  file('other/bunny', program.replace('env node', 'env bun'), 0o755);
  file('plain', 'plain');
  file('program.json', JSON.stringify(life.plan ?? {}));
  for (const [name, text] of Object.entries({ 'opencode.json': '{}', ...life.project })) file(`project/${name}`, text);
  const id = `path_${Buffer.from('/p/project').toString('base64url')}`;
  file('data/settings.json', JSON.stringify({ projects: [{ id, path: '/p/project', label: 'Lab', addedAt: 1700000000000 }], activeProjectId: id, lastDirectory: '/p/project', ...life.settings }));
  for (const [name, text] of Object.entries(seedFiles(PASSWORD))) file(`data/${name}`, text);
  const port = await freePort();
  const env: Record<string, string> = {
    PATH: '/p/tools:/usr/local/bin:/usr/bin:/bin', HOME: '/p/home', LANG: 'C.UTF-8', TZ: 'UTC', TMPDIR: '/p/tmp', SHELL: '/bin/sh',
    XDG_CONFIG_HOME: '/p/home/.config', XDG_DATA_HOME: '/p/home/.local/share', XDG_CACHE_HOME: '/p/home/.cache', XDG_STATE_HOME: '/p/home/.local/state',
    OPENCHAMBER_DATA_DIR: '/p/data', OPENCHAMBER_SKIP_ONBOARDING: '1', OPENCODE_DISABLE_MODELS_FETCH: '1', ...life.env,
  };
  let command: string[];
  if (kind === 'blood') {
    const place = path.join(root, 'package');
    if (!existsSync(place)) {
      cpSync(path.dirname(realpathSync(binary)), path.join(place, 'libexec'), { recursive: true });
      cpSync(realpathSync(binary), path.join(place, 'libexec/server'));
      mkdirSync(path.join(place, 'dist'));
      writeFileSync(path.join(place, 'dist/index.html'), '<!doctype html><title>parity</title>');
    }
    command = [path.join(place, 'libexec/server'), '--port', String(port)];
    Object.assign(env, { LD_LIBRARY_PATH: `${place}/libexec/lib:${kit}`, OPENCHAMBER_LOCAL_PERSISTENT: '1', OPENCHAMBER_LOCAL_CLI_UI: '1', OPENCHAMBER_LOCAL_OPENCODE_DISCOVER: '1',
      OPENCHAMBER_LOCAL_SERVER_ID: SERVER_ID, OPENCHAMBER_LOCAL_DIRECTORY: '/p/project', OPENCHAMBER_LOCAL_UI_PASSWORD: PASSWORD, OPENCHAMBER_LOCAL_TOKEN: randomBytes(32).toString('hex'), OPENCHAMBER_LOCAL_DIST: `${place}/dist` });
  } else {
    // The command line refuses to start without a program, the server itself does not.
    command = ['/usr/bin/node', ...(life.absent ? [path.join(old, 'packages/web/build/server/index.js')] : [path.join(old, 'packages/web/build/bin/cli.js'), 'serve', '--foreground']), '--host', '127.0.0.1', '--port', String(port)];
    env.OPENCHAMBER_UI_PASSWORD = PASSWORD;
  }
  // A service that runs before the server comes.
  if (life.service) command = ['/bin/sh', '-c', 'STUB_VERSION=$1 /p/other/mine serve --service </dev/null >/dev/null 2>&1 & shift; sleep 1; exec "$@"', 'sh', life.service, ...command];
  const child = spawn(['bwrap', '--die-with-parent', '--unshare-pid', '--tmpfs', '/', '--ro-bind', '/usr', '/usr', '--ro-bind', '/etc', '/etc',
    ...['resolv.conf', 'nsswitch.conf'].flatMap((name) => ['--ro-bind', path.join(root, name), `/etc/${name}`]),
    ...['bin', 'sbin', 'lib', 'lib64'].flatMap((name) => ['--symlink', `usr/${name}`, `/${name}`]), '--dev', '/dev', '--proc', '/proc', '--dir', '/tmp', '--ro-bind', old, old,
    // The machine may have an OpenCode of its own there.
    '--tmpfs', '/usr/local/bin', '--ro-bind', realpathSync('/usr/bin/node'), '/usr/local/bin/node',
    // Neither server has a bundled OpenCode here, so both search for the program.
    '--tmpfs', path.join(old, 'packages/web/build/opencode-server'), ...(existsSync(kit) ? ['--ro-bind', kit, kit] : []),
    '--ro-bind', path.join(root, 'package'), path.join(root, 'package'), '--bind', dir, '/p', '--chdir', '/p/project', '--clearenv',
    ...Object.entries(env).flatMap(([key, value]) => ['--setenv', key, value]), ...command],
  { env: { PATH: process.env.PATH ?? '' }, stdout: Bun.file(path.join(dir, 'log.txt')), stderr: Bun.file(path.join(dir, 'err.txt')) });
  const url = `http://127.0.0.1:${port}`;
  const notes: Record<string, unknown> = {};
  try {
    let cookie = '';
    for (let i = 0; i < 600 && !cookie && child.exitCode === null; i += 1) {
      const login = await fetch(`${url}/auth/session`, { method: 'POST', body: JSON.stringify({ password: PASSWORD }), headers: { origin: url, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' } }).catch(() => null);
      if (login?.ok) cookie = login.headers.getSetCookie().map((value) => value.split(';')[0]).join('; '); else await Bun.sleep(100);
    }
    if (!cookie) return { server: `did not start: ${readFileSync(path.join(dir, 'err.txt'), 'utf8').slice(-400)}` };
    const ask = async (method: string, at: string, body?: unknown): Promise<[number, unknown]> => {
      const reply = await fetch(url + at, { method, headers: { cookie, origin: url, 'sec-fetch-site': 'same-origin', ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const text = await reply.text();
      try { return [reply.status, JSON.parse(text)]; } catch { return [reply.status, text]; }
    };
    const started = (): Row[] => existsSync(path.join(dir, 'program.log')) ? readFileSync(path.join(dir, 'program.log'), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Row) : [];
    const health = async () => {
      const [, body] = await ask('GET', '/health') as [number, Record<string, unknown>];
      return Object.fromEntries(['openCodeRunning', 'isOpenCodeReady', 'lastOpenCodeError', 'openCodeAuthSource', 'openCodeSecureConnection', 'openCodeWatchShortage'].map((key) => [key, body[key] ?? null]));
    };
    const until: Run['until'] = async (done, seconds = 40) => { const end = Date.now() + seconds * 1000; while (Date.now() < end) { if (await done()) return true; await Bun.sleep(150); } return false; };
    await life.steps({ note: (label, value) => { notes[label] = value; }, get: (at) => ask('GET', at), post: (at, body) => ask('POST', at, body), put: (at, body) => ask('PUT', at, body),
      plan: (plan) => file('program.json', JSON.stringify(plan)), started, until, file, health, managed: () => { const at = started().at(-1)?.env.OPENCODE_CONFIG; return at ? JSON.parse(readFileSync(path.join(dir, at.slice(3)), 'utf8')) as unknown : null; }, seen: (name) => existsSync(path.join(dir, name)) ? readFileSync(path.join(dir, name), 'utf8') : '',
      up: async () => (await health()).openCodeRunning === true,
      kill: () => { Bun.spawnSync(['pkill', '-9', '-P', String(child.pid), '-f', 'x^']); const inside = Bun.spawnSync(['pgrep', '-f', 'tools/opencode serve']).stdout.toString().trim().split('\n').filter((pid) => { try { return realpathSync(`/proc/${pid}/root/p`) !== '' && readFileSync(`/proc/${pid}/mountinfo`, 'utf8').includes(path.basename(dir)); } catch { return false; } }); for (const pid of inside) process.kill(Number(pid), 'SIGKILL'); } });
  } catch (error) { notes.broke = String(error); }
  finally { child.kill('SIGTERM'); await Promise.race([child.exited, Bun.sleep(8000)]); child.kill('SIGKILL'); await child.exited; }
  return notes;
}
mkdirSync(path.join(root, 'package'), { recursive: true });
rmSync(path.join(root, 'package'), { recursive: true });
cpSync(path.dirname(realpathSync(binary)), path.join(root, 'package/libexec'), { recursive: true });
cpSync(realpathSync(binary), path.join(root, 'package/libexec/server'));
mkdirSync(path.join(root, 'package/dist'));
writeFileSync(path.join(root, 'package/dist/index.html'), '<!doctype html><title>parity</title>');
const calm = (value: unknown) => JSON.stringify(sorted(value))?.replaceAll(/\b1\d{12}\b/g, '<now>').replaceAll(/(\\?"expiresAt\\?":)\d+/g, '$1<time>').replaceAll(/\/p\/data\/(run\/instances\/[^/"]+\/)?opencode\.managed\.json/g, '<managed config>');
const sorted = (value: unknown): unknown => (Array.isArray(value) ? value.map(sorted) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, item]) => [key, sorted(item)])) : value);
const found: { life: string; note: string; old: unknown; now: unknown }[] = [];
let notes = 0;
try {
  const waiting = lives.filter((life) => only.test(life.name));
  const work = async () => { for (let life = waiting.shift(); life; life = waiting.shift()) {
    const [before, now] = await Promise.all([play('old', life), play('blood', life)]);
    for (const note of new Set([...Object.keys(before), ...Object.keys(now)])) {
      notes += 1;
      if (calm(before[note]) !== calm(now[note])) found.push({ life: life.name, note, old: before[note] ?? null, now: now[note] ?? null });
    }
  } };
  await Promise.all([work(), work(), work(), work()]);
} finally { rmSync(root, { recursive: true, force: true }); }
writeFileSync(out, JSON.stringify(found, null, 1));
console.log(`${notes} observations, ${found.length} differ`);
for (const row of found) console.log(`\n${row.life} | ${row.note}\n  OLD ${JSON.stringify(row.old)}\n  NEW ${JSON.stringify(row.now)}`);

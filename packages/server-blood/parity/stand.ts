// Starts every server of a comparison once and keeps them until Ctrl+C, or until nobody used them
// for 15 minutes: three servers hold over 1 GB of memory.
//   bun stand.ts <state.json> <old checkout> [--late=ms] [--world] [--managed] [--seed=scenes/pulls.ts] [--env=NAME=value ...] [name=server binary ...]
// `a` and `b` are the old server twice, what differs between them is noise.
// Each server sees the same paths, because bwrap mounts its own folders at /p.
import { spawn, type Subprocess } from 'bun';
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import path from 'node:path';
import { startStub } from './stub.ts';
import { openWorld } from './world.ts';
import { ordinaryFolders, PASSWORD, seedFiles, TUNNEL_HOST } from './fixtures.ts';
import { early } from './early.ts';
import { clockEnv, clockMount } from './clock.ts';

process.umask(0o077);
const [statePath, checkout, ...rest] = process.argv.slice(2);
if (!statePath || !checkout) throw new Error('Usage: stand.ts <state.json> <old checkout> [--open] [--tunnel] [--world] [--alone] [--env=NAME=value] [name=server ...]');
// Without a password the server uses its host guard; signin-open compares that frame.
const open = rest.includes('--open');
// A stand-in for cloudflared, so a public tunnel can be open without leaving this machine.
const tunnel = rest.includes('--tunnel');
const binaries = rest.filter((item) => !item.startsWith('--'));
// The daily check compares with a recording and needs no old server.
const alone = rest.includes('--alone');
// With --managed each server starts its own OpenCode, which hands every question to the stand-in.
const managed = rest.includes('--managed');
// --late=<ms> holds that OpenCode back and asks each server from its first second on (early.ts).
const late = Number(rest.find((item) => item.startsWith('--late='))?.slice(7) ?? 0);
// With --world every public host leads to world.mjs on this machine.
const outside = rest.includes('--world') ? await openWorld(2 + binaries.length) : null;
const here = import.meta.dir;
// --seed=<scenes file> lets that file prepare each server's folder before the start.
const seedFrom = rest.find((item) => item.startsWith('--seed='))?.slice(7);
const seed = seedFrom ? (await import(path.resolve(seedFrom)) as { seed: (dir: string) => void }).seed : null;
const old = realpathSync(checkout);
const version = process.env.PARITY_VERSION ?? (JSON.parse(readFileSync(path.join(old, 'package.json'), 'utf8')) as { version?: string }).version ?? '0.0.0';
const fixedGit = process.env.PARITY_FIXED_GIT === '1';
// Memory, not disk: both servers sync every settings write.
// A network of its own makes the stand root, and root's tar or ssh keep other rights than a person's. The servers get the person back.
const outer = /^\s*0\s+(\d+)\s+1\s*$/.exec(readFileSync('/proc/self/uid_map', 'utf8'))?.[1];
const person = process.env.PARITY_NET_ISOLATED && outer ? ['--unshare-user', '--uid', outer, '--gid', /^\s*0\s+(\d+)/.exec(readFileSync('/proc/self/gid_map', 'utf8'))?.[1] ?? outer] : [];
const root = mkdtempSync(path.join(existsSync('/dev/shm') ? '/dev/shm' : homedir(), 'parity-'));
const kit = path.join(homedir(), '.local/share/openchamber-build/linux-x64-v4/sysroot/usr/lib/x86_64-linux-gnu');
// No name resolves inside a stand: both servers look up public services on their own.
// PARITY_NET=1 leaves the names of the real network, for a model that a server fetches itself.
const offline: Record<string, string> = process.env.PARITY_NET ? {} : { 'resolv.conf': 'nameserver 127.53.0.1\noptions timeout:1 attempts:1\n', 'nsswitch.conf': 'passwd: files\ngroup: files\nhosts: files dns\n' };
for (const [name, text] of Object.entries(offline)) writeFileSync(path.join(root, name), text, { mode: 0o644 });
const gitWrap = fixedGit ? path.join(root, 'git-wrap') : '';
if (gitWrap) { mkdirSync(gitWrap); writeFileSync(path.join(gitWrap, 'git'), '#!/bin/sh\n[ -n "${GIT_AUTHOR_DATE:-}" ] || export GIT_AUTHOR_DATE=2026-01-02T03:04:05Z\n[ -n "${GIT_COMMITTER_DATE:-}" ] || export GIT_COMMITTER_DATE=2026-01-02T03:04:05Z\nexec /usr/lib/git-core/git "$@"\n', { mode: 0o755 }); }
const freePort = () => new Promise<number>((done) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const address = probe.address();
    probe.close(() => done(typeof address === 'object' && address ? address.port : 0));
  });
});
export type Server = { name: string; url: string; cookie: string; open?: boolean; openCookie?: string; dir: string; hook: string; stub: string; world?: string };
const children: Subprocess[] = [];
const stubs: ReturnType<typeof startStub>[] = [];
// One invented password for every server and every stand, so seeded state means the same thing to each.
const password = PASSWORD;

async function start(name: string, binary: string): Promise<Server> {
  const dir = path.join(root, name);
  for (const part of ['home', 'data', 'project', 'tmp']) mkdirSync(path.join(dir, part), { recursive: true });
  writeFileSync(path.join(dir, 'project/opencode.json'), '{}');
  const project = `path_${Buffer.from('/p/project').toString('base64url')}`;
  writeFileSync(path.join(dir, 'data/settings.json'), JSON.stringify({ projects: [{ id: project, path: '/p/project', label: 'Lab', addedAt: 1700000000000 }], activeProjectId: project, lastDirectory: '/p/project' }));
  for (const [name, text] of Object.entries(seedFiles(password))) writeFileSync(path.join(dir, 'data', name), text, { mode: 0o600 });
  seed?.(dir);
  if (tunnel) {
    mkdirSync(path.join(dir, 'tools'));
    writeFileSync(path.join(dir, 'tools/cloudflared'), `#!/bin/bash
[[ $1 == --version ]] && { echo 'cloudflared version 2026.1.0 (built 2026-01-01)'; exit 0; }
echo 'INF |  https://${TUNNEL_HOST}  |' >&2
exec sleep 3600
`, { mode: 0o755 });
  }
  const stub = startStub();
  stubs.push(stub);
  const port = await freePort();
  const hookPort = await freePort();
  // Never inherit the environment: a developer's shell holds real keys.
  const env: Record<string, string> = {
    PATH: '/p/tools:/usr/local/bin:/usr/bin:/bin', HOME: '/p/home', LANG: 'C.UTF-8', TZ: 'UTC', TMPDIR: '/p/tmp',
    XDG_CONFIG_HOME: '/p/home/.config', XDG_DATA_HOME: '/p/home/.local/share', XDG_CACHE_HOME: '/p/home/.cache', XDG_STATE_HOME: '/p/home/.local/state',
    OPENCHAMBER_DATA_DIR: '/p/data', OPENCHAMBER_SKIP_ONBOARDING: '1', OPENCODE_SKIP_START: 'true', OPENCODE_PORT: String(stub.port),
    // The Blood server takes a running OpenCode only in its Docker mode, so both run in it.
    OPENCHAMBER_DOCKER: '1', OPENCODE_DISABLE_MODELS_FETCH: '1', OPENCODE_DISABLE_AUTOUPDATE: '1',
    ...clockEnv(),
    // Short enough to wait for.
    ...(process.env.PARITY_PERSON ? { OPENCHAMBER_FS_EXEC_TIMEOUT_MS: '2500' } : {}),
    ...Object.fromEntries(rest.filter((item) => item.startsWith('--env=')).map((item) => { const [key = '', ...value] = item.slice(6).split('='); return [key, value.join('=')]; })),
  };
  if (managed) {
    for (const key of ['OPENCODE_SKIP_START', 'OPENCODE_PORT', 'OPENCHAMBER_DOCKER']) delete env[key];
    mkdirSync(path.join(dir, 'tools'), { recursive: true });
    writeFileSync(path.join(dir, 'tools/opencode'), readFileSync(path.join(here, 'opencode/program.mjs')), { mode: 0o755 });
    writeFileSync(path.join(dir, 'program.json'), JSON.stringify({ forward: stub.port, late }));
    env.OPENCODE_BINARY = '/p/tools/opencode';
  }
  // PARITY_DESKTOP=1 starts both the way the app does, and Blood with the key of a window instead of the command's own.
  if (process.env.PARITY_DESKTOP) env.OPENCHAMBER_RUNTIME = 'desktop';
  const number = names.indexOf(name);
  if (outside) Object.assign(env, { NODE_EXTRA_CA_CERTS: outside.ca, GIT_SSL_CAINFO: outside.ca });
  let command: string[];
  if (binary) {
    const libexec = path.dirname(realpathSync(binary));
    // The server takes its interface only from beside libexec. A stub page is enough here.
    const place = path.join(root, `${name}-package`);
    cpSync(libexec, path.join(place, 'libexec'), { recursive: true });
    cpSync(realpathSync(binary), path.join(place, 'libexec/server'));
    mkdirSync(path.join(place, 'dist'));
    // The command line starts the server's log before the server itself, and the old stand runs through it.
    mkdirSync(path.join(dir, 'data/logs'), { recursive: true });
    writeFileSync(path.join(dir, 'data/logs', `openchamber-${port}.log`), '');
    writeFileSync(path.join(place, 'dist/index.html'), '<!doctype html><title>parity</title>');
    mkdirSync(path.join(place, 'opencode-server'));
    writeFileSync(path.join(place, 'opencode-server/serve.mjs'), '');
    command = [path.join(place, 'libexec/server'), '--port', String(port)];
    Object.assign(env, {
      LD_LIBRARY_PATH: `${place}/libexec/lib:${kit}`, OPENCHAMBER_LOCAL_PERSISTENT: '1', OPENCHAMBER_LOCAL_CLI_UI: '1', OPENCHAMBER_LOCAL_DICTATION: 'native',
      OPENCHAMBER_VERSION: version, OPENCHAMBER_LOCAL_DIRECTORY: '/p/project',
      OPENCHAMBER_LOCAL_TOKEN: randomBytes(32).toString('hex'), OPENCHAMBER_LOCAL_DIST: `${place}/dist`,
      // The OpenCode the old server carries beside itself.
      OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR: path.join(place, 'opencode-server'),
    });
    if (process.env.PARITY_DESKTOP) {
      delete env.OPENCHAMBER_LOCAL_CLI_UI;
      Object.assign(env, { OPENCHAMBER_LOCAL_TOKEN: `oc_client_desktop_${randomBytes(32).toString('base64url')}` });
    }
    if (managed) env.OPENCHAMBER_LOCAL_OPENCODE_DISCOVER = '1';
    if (!open) env.OPENCHAMBER_LOCAL_UI_PASSWORD = password;
    // Docker mode refuses an empty UI password; without it the server starts open, with no upstream.
    if (open) delete env.OPENCHAMBER_DOCKER;
  } else {
    const hook = path.join(here, 'old-hook.mjs');
    command = ['/usr/bin/node', `--import=${hook}`, path.join(old, 'packages/web/build/bin/cli.js'), 'serve', '--foreground', '--host', '127.0.0.1', '--port', String(port)];
    Object.assign(env, { PARITY_HOOK_PORT: String(hookPort),
      PARITY_ZOD: realpathSync(path.join(old, 'packages/web/node_modules/zod')) + '/index.js' });
    if (!open) env.OPENCHAMBER_UI_PASSWORD = password;
  }
  // A person's server is not root and has the usual mask: with PARITY_PERSON closed files and folders refuse it,
  // and new names show a mode that either server sets itself. PARITY_PERSON=mask only sets the mask.
  ordinaryFolders(dir);
  const child = spawn(['bwrap', '--die-with-parent', ...person, ...(process.env.PARITY_PERSON === '1' ? ['--cap-drop', 'ALL'] : []), '--tmpfs', '/', '--ro-bind', '/usr', '/usr', ...(gitWrap ? ['--ro-bind', path.join(gitWrap, 'git'), '/usr/bin/git'] : []), '--ro-bind', '/etc', '/etc',
    ...Object.keys(offline).flatMap((name) => ['--ro-bind', path.join(root, name), `/etc/${name}`]),
    ...['bin', 'sbin', 'lib', 'lib64'].flatMap((name) => ['--symlink', `usr/${name}`, `/${name}`]), '--dev', '/dev', '--proc', '/proc', '--dir', '/tmp',
    '--ro-bind', old, old, '--ro-bind', here, here, ...(process.env.PARITY_MODELS ? ['--ro-bind', realpathSync(process.env.PARITY_MODELS), '/models'] : []), ...(existsSync(kit) ? ['--ro-bind', kit, kit] : []),
    ...(outside ? outside.binds(number) : []), ...clockMount(), '--bind', root, root, '--bind', dir, '/p', '--chdir', '/p/project', '--clearenv',
    ...Object.entries(env).flatMap(([key, value]) => ['--setenv', key, value]), ...(process.env.PARITY_PERSON ? ['/bin/sh', '-c', 'umask 022; exec "$0" "$@"'] : []), ...command],
  { env: { PATH: process.env.PATH ?? '' }, stdout: Bun.file(path.join(dir, 'log.txt')), stderr: Bun.file(path.join(dir, 'err.txt')) });
  children.push(child);
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 300; i += 1) {
    if (child.exitCode !== null) break;
    const headers = { origin: url, 'sec-fetch-site': 'same-origin' };
    const login = open
      ? await fetch(`${url}/auth/session`, { headers }).catch(() => null)
      : await fetch(`${url}/auth/session`, { method: 'POST', body: JSON.stringify({ password }),
        headers: { ...headers, 'content-type': 'application/json' } }).catch(() => null);
    if (login?.ok) {
      const pairs = login.headers.getSetCookie().map((value) => value.split(';')[0]).filter((value) => value.includes('='));
      const cookie = pairs.join('; ');
      const openCookie = cookie || `oc_ui_session_${port}=invented-open-session`;
      if (late) await early(name, url, cookie, late);
      return { name, url, cookie, open: open || undefined, openCookie: open ? openCookie : undefined,
        dir, hook: binary ? '' : `http://127.0.0.1:${hookPort}`, stub: `http://127.0.0.1:${control.port}/${name}`, ...(outside ? { world: outside.control(number) } : {}) };
    }
    await Bun.sleep(100);
  }
  throw new Error(`${name} did not start:\n${await Bun.file(path.join(dir, 'log.txt')).text()}\n${await Bun.file(path.join(dir, 'err.txt')).text()}`);
}

// What each server asked OpenCode, for the comparison process.
const names: string[] = [];
let used = Date.now();
const control = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(request) {
  used = Date.now();
  const [name, verb] = new URL(request.url).pathname.slice(1).split('/');
  const stub = stubs[names.indexOf(name ?? '')];
  // PUT sets the answers of a scene, POST .../events sends events to whoever listens, POST .../beat the heartbeat of their stream.
  if (stub && request.method === 'PUT') { stub.scene(await request.json()); return new Response(null, { status: 204 }); }
  if (stub && request.method === 'POST' && verb === 'beat') { stub.beat(); return new Response(null, { status: 204 }); }
  if (stub && request.method === 'POST' && verb === 'events') { stub.send(await request.json()); return new Response(null, { status: 204 }); }
  return stub ? Response.json(stub.log.splice(0)) : new Response(null, { status: 404 });
} });
const stop = async () => {
  for (const child of children) child.kill('SIGTERM');
  await Promise.race([Promise.all(children.map((child) => child.exited)), Bun.sleep(8000)]);
  for (const child of children) child.kill('SIGKILL');
  for (const stub of stubs) stub.stop();
  outside?.stop();
  rmSync(root, { recursive: true, force: true });
  rmSync(statePath, { force: true });
};
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => stop().then(() => process.exit(0)));
setInterval(() => { if (Date.now() - used > 15 * 60_000) { console.log('nobody used the servers for 15 minutes, stopped'); void stop().then(() => process.exit(0)); } }, 30_000);
try {
  const began = performance.now();
  const servers: Server[] = [];
  for (const [name, binary] of [...(alone ? [] : [['a', ''], ['b', '']]), ...binaries.map((item) => item.split('=', 2))] as [string, string][]) {
    names.push(name);
    servers.push(await start(name, binary));
  }
  writeFileSync(statePath, JSON.stringify({ old, servers }, null, 2));
  console.log(`${servers.length} servers in ${Math.round(performance.now() - began)} ms, state ${statePath}`);
} catch (error) {
  console.error(String(error));
  await stop();
  process.exit(1);
}

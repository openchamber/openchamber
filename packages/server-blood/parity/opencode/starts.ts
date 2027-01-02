// Measures how long each server takes until OpenCode is ready, with the real OpenCode server of the old checkout.
//   bun opencode/starts.ts <old checkout> <name=server binary or package folder>... [--runs 10]
// Every run starts on a new profile and then once more on the used one. /health is asked every 50 ms.
// Times are milliseconds since the server process was created: it listens, the OpenCode process exists,
// OpenCode listens, /health says ready.
import { clockEnv, clockMount } from '../clock.ts';
import { spawn } from 'bun';
import { randomBytes } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import path from 'node:path';
import { PASSWORD } from '../fixtures.ts';

process.umask(0o077);
const args = process.argv.slice(2);
const at = args.indexOf('--runs');
const runs = at < 0 ? 10 : Number(args.splice(at, 2)[1]);
const old = realpathSync(args.shift() ?? '');
const root = mkdtempSync(path.join(homedir(), '.parity-starts-'));
const kit = path.join(homedir(), '.local/share/openchamber-build/linux-x64-v4/sysroot/usr/lib/x86_64-linux-gnu');
const core = path.join(old, 'packages/web/build/opencode-server');
writeFileSync(path.join(root, 'resolv.conf'), '');
chmodSync(path.join(root, 'resolv.conf'), 0o644);
const freePort = () => new Promise<number>((done) => {
  const probe = createServer().listen(0, '127.0.0.1', () => { const where = probe.address(); probe.close(() => done(typeof where === 'object' && where ? where.port : 0)); });
});
const packages = new Map<string, string>();
for (const item of args) {
  const [name = '', from = ''] = item.split('=', 2);
  const real = realpathSync(from);
  if (existsSync(path.join(real, 'bin/openchamber-server'))) { packages.set(name, real); continue; }
  const place = path.join(root, name);
  cpSync(path.dirname(real), path.join(place, 'libexec'), { recursive: true });
  cpSync(real, path.join(place, 'libexec/server'));
  mkdirSync(path.join(place, 'dist'));
  writeFileSync(path.join(place, 'dist/index.html'), '<!doctype html><title>parity</title>');
  packages.set(name, place);
}

type Stage = 'listen' | 'created' | 'answers' | 'ready';
type Times = Record<Stage, number>;
const listening = (port: number) => readFileSync('/proc/net/tcp', 'utf8').split('\n').find((row) => row.includes(`:${port.toString(16).toUpperCase().padStart(4, '0')} 00000000:0000 0A`));
// The OpenCode of this run, found by its mount of the run's own folder.
const program = (dir: string) => readdirSync('/proc').filter((pid) => /^\d+$/.test(pid)).find((pid) => {
  try {
    // Node shows the title OpenCode instead of its command line once it runs.
    return /^OpenCode|serve\.mjs/.test(readFileSync(`/proc/${pid}/cmdline`, 'utf8')) && !readFileSync(`/proc/${pid}/comm`, 'utf8').startsWith('bwrap')
      && readFileSync(`/proc/${pid}/mountinfo`, 'utf8').includes(dir);
  } catch { return false; }
});
const serves = (pid: string) => {
  try {
    const sockets = new Set(readdirSync(`/proc/${pid}/fd`).flatMap((fd) => { try { return /socket:\[(\d+)\]/.exec(readlinkSync(`/proc/${pid}/fd/${fd}`))?.[1] ?? []; } catch { return []; } }));
    return readFileSync('/proc/net/tcp', 'utf8').split('\n').some((row) => { const cells = row.trim().split(/\s+/); return cells[3] === '0A' && sockets.has(cells[9] ?? ''); });
  } catch { return false; }
};

async function start(name: string, dir: string): Promise<Times> {
  const port = await freePort();
  const env: Record<string, string> = {
    ...clockEnv(),
    PATH: '/usr/local/bin:/usr/bin:/bin', HOME: '/p/home', LANG: 'C.UTF-8', TZ: 'UTC', TMPDIR: '/p/tmp', SHELL: '/bin/sh',
    OPENCHAMBER_DATA_DIR: '/p/data', OPENCHAMBER_SKIP_ONBOARDING: '1', OPENCODE_DISABLE_MODELS_FETCH: '1',
    OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR: core,
  };
  const place = packages.get(name);
  let command: string[];
  if (place) {
    const launcher = path.join(place, 'bin/openchamber-server');
    command = [existsSync(launcher) ? launcher : path.join(place, 'libexec/server'), '--port', String(port)];
    Object.assign(env, { OPENCHAMBER_VERSION: '2.12.1', LD_LIBRARY_PATH: `${place}/libexec/lib:${place}/lib:${kit}`, OPENCHAMBER_LOCAL_PERSISTENT: '1', OPENCHAMBER_LOCAL_CLI_UI: '1',
      OPENCHAMBER_LOCAL_OPENCODE_DISCOVER: '1', OPENCHAMBER_LOCAL_DIRECTORY: '/p/project', OPENCHAMBER_LOCAL_UI_PASSWORD: PASSWORD,
      OPENCHAMBER_LOCAL_TOKEN: randomBytes(32).toString('hex'), OPENCHAMBER_LOCAL_DIST: `${place}/dist` });
  } else {
    command = ['/usr/bin/node', path.join(old, 'packages/web/build/bin/cli.js'), 'serve', '--foreground', '--host', '127.0.0.1', '--port', String(port)];
    env.OPENCHAMBER_UI_PASSWORD = PASSWORD;
  }
  const began = performance.now();
  const child = spawn(['bwrap', '--die-with-parent', '--unshare-pid', '--tmpfs', '/', '--ro-bind', '/usr', '/usr', '--ro-bind', '/etc', '/etc', '--ro-bind', path.join(root, 'resolv.conf'), '/etc/resolv.conf',
    ...['bin', 'sbin', 'lib', 'lib64'].flatMap((part) => ['--symlink', `usr/${part}`, `/${part}`]), '--dev', '/dev', '--proc', '/proc', '--dir', '/tmp', ...clockMount(), '--ro-bind', old, old,
    ...(existsSync(kit) ? ['--ro-bind', kit, kit] : []), ...(place ? ['--ro-bind', place, place] : []), '--bind', dir, '/p', '--chdir', '/p/project', '--clearenv',
    ...Object.entries(env).flatMap(([key, value]) => ['--setenv', key, value]), ...command],
  { env: { PATH: process.env.PATH ?? '' }, stdout: Bun.file(path.join(dir, 'log.txt')), stderr: Bun.file(path.join(dir, 'err.txt')) });
  const times: Partial<Times> = {};
  const mark = (stage: Stage) => { times[stage] ??= Math.round(performance.now() - began); };
  try {
    const health = (async () => {
      while (times.ready === undefined && child.exitCode === null) {
        const body = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(5000) }).then((reply) => reply.json() as Promise<{ isOpenCodeReady?: boolean }>).catch(() => null);
        if (body?.isOpenCodeReady === true) mark('ready'); else await Bun.sleep(50);
      }
    })();
    let pid: string | undefined;
    while (times.ready === undefined) {
      if (child.exitCode !== null || performance.now() - began > 60_000) throw new Error(`${name} did not get ready: ${readFileSync(path.join(dir, 'err.txt'), 'utf8').slice(-600)}`);
      if (times.listen === undefined && listening(port)) mark('listen');
      pid ??= times.listen === undefined ? undefined : program(path.basename(dir));
      if (pid) { mark('created'); if (times.answers === undefined && serves(pid)) mark('answers'); }
      await Bun.sleep(10);
    }
    await health;
    for (const stage of ['listen', 'created', 'answers'] as const) mark(stage);
    return times as Times;
  } finally { child.kill('SIGTERM'); await Promise.race([child.exited, Bun.sleep(8000)]); child.kill('SIGKILL'); await child.exited; }
}

const stages: Stage[] = ['listen', 'created', 'answers', 'ready'];
const seen: Record<string, Times[]> = {};
try {
  // The servers take turns, so that a busy minute of the machine meets them all.
  for (let run = 0; run < runs; run += 1) for (const name of ['old', ...packages.keys()]) {
    const dir = path.join(root, `${name}-${run}-run`);
    // The server makes its own profile.
    for (const part of ['home', 'project', 'tmp']) mkdirSync(path.join(dir, part), { recursive: true });
    for (const profile of ['clean', 'used']) (seen[`${name} ${profile}`] ??= []).push(await start(name, dir));
    rmSync(dir, { recursive: true, force: true });
  }
} finally {
  const middle = (list: number[]) => { const sorted = list.toSorted((a, b) => a - b); return sorted[Math.floor(sorted.length / 2)]; };
  console.log(['server and profile', ...stages.map((stage) => `${stage} median (min-max)`)].join(' | '));
  for (const [name, rows] of Object.entries(seen)) console.log([name, ...stages.map((stage) => { const list = rows.map((row) => row[stage]); return `${middle(list)} (${Math.min(...list)}-${Math.max(...list)})`; })].join(' | '));
  rmSync(root, { recursive: true, force: true });
}

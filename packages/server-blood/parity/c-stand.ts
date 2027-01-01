// Helper C stand: one old server and one Blood server with the same shared
// static fixture, cleared environment, separate profiles. Prints state.json.
// Run it inside only a loopback network namespace:
//   unshare -rn bash -c 'ip link set lo up; bun c-stand.ts ...'
// bun c-stand.ts <state.json> <old checkout> <blood binary>
import { spawn } from 'bun';
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { startStub } from './stub.ts';

process.umask(0o077);
const [statePath, checkout, binary] = process.argv.slice(2);
if (!statePath || !checkout || !binary) throw new Error('Usage: c-stand.ts <state.json> <old checkout> <blood binary>');
const old = realpathSync(checkout);
const root = mkdtempSync(path.join(existsSync('/dev/shm') ? '/dev/shm' : homedir(), 'c-stand-'));
const kit = path.join(homedir(), '.local/share/openchamber-build/linux-x64-v3/sysroot/usr/lib/x86_64-linux-gnu');


const project = path.join(root, 'project');
mkdirSync(project, { recursive: true });
writeFileSync(path.join(project, 'opencode.json'), '{}');
const projectId = `path_${Buffer.from(project).toString('base64url')}`;
const stub = startStub();
const password = randomBytes(24).toString('hex');
const children: ReturnType<typeof spawn>[] = [];

// Blood package: copy the binary's own directory into place/libexec with the
// binary inside it, and the shared dist beside libexec, as stand.ts does.
const source = path.dirname(realpathSync(binary));
const place = path.join(root, 'blood-package');
if (existsSync(path.join(source, 'libexec'))) {
  cpSync(path.join(source, 'libexec'), path.join(place, 'libexec'), { recursive: true });
  cpSync(realpathSync(binary), path.join(place, 'libexec/server'));
} else {
  cpSync(source, path.join(place, 'libexec'), { recursive: true });
  cpSync(realpathSync(binary), path.join(place, 'libexec/server'));
}

// The same dist fixture for both servers, beside Blood's libexec.
const dist = path.join(place, 'dist');
mkdirSync(path.join(dist, 'assets'), { recursive: true });
mkdirSync(path.join(dist, 'nested'), { recursive: true });
writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>parity</title><body>index</body>');
writeFileSync(path.join(dist, 'other.html'), '<!doctype html><title>other</title>');
writeFileSync(path.join(dist, 'sw.js'), 'self.addEventListener("fetch", () => {});');
writeFileSync(path.join(dist, 'app.js'), 'console.log("app");');
writeFileSync(path.join(dist, 'style.css'), 'body{color:red}');
writeFileSync(path.join(dist, 'assets', 'index-abc123.js'), 'console.log("hashed");');
writeFileSync(path.join(dist, 'assets', 'index-abc123.css'), 'body{color:blue}');
writeFileSync(path.join(dist, 'favicon.ico'), 'ICO');
writeFileSync(path.join(dist, 'logo.png'), 'PNGDATA');
writeFileSync(path.join(dist, 'nested', 'page.html'), '<!doctype html><title>nested</title>');
writeFileSync(path.join(dist, 'data.json'), '{"a":1}');

function freePort() {
  return new Promise<number>((done) => {
    const probe = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data() {} } });
    const port = probe.port;
    probe.stop();
    done(port);
  });
}

async function start(name: string, command: string[], env: Record<string, string>) {
  const dir = path.join(root, name);
  for (const part of ['home', 'data', 'tmp']) mkdirSync(path.join(dir, part), { recursive: true });
  writeFileSync(path.join(dir, 'data/settings.json'), JSON.stringify({
    projects: [{ id: projectId, path: project, label: 'Lab', addedAt: 1700000000000 }],
    activeProjectId: projectId, lastDirectory: project,
  }));
  const port = await freePort();
  const fullEnv = {
    PATH: '/usr/local/bin:/usr/bin:/bin', HOME: path.join(dir, 'home'), LANG: 'C.UTF-8', TZ: 'UTC', TMPDIR: path.join(dir, 'tmp'),
    XDG_CONFIG_HOME: path.join(dir, 'home', '.config'), XDG_DATA_HOME: path.join(dir, 'home', '.local/share'),
    XDG_CACHE_HOME: path.join(dir, 'home', '.cache'), XDG_STATE_HOME: path.join(dir, 'home', '.local/state'),
    OPENCHAMBER_DATA_DIR: path.join(dir, 'data'), OPENCHAMBER_SKIP_ONBOARDING: '1', OPENCODE_SKIP_START: 'true',
    OPENCODE_PORT: String(stub.port), OPENCHAMBER_DOCKER: '1', OPENCODE_DISABLE_MODELS_FETCH: '1', OPENCODE_DISABLE_AUTOUPDATE: '1',
    ...(process.env.C_UPDATE_API ? { OPENCHAMBER_UPDATE_API_URL: process.env.C_UPDATE_API } : {}),
    ...(process.env.C_NPM_REGISTRY ? { npm_config_registry: process.env.C_NPM_REGISTRY, NPM_CONFIG_REGISTRY: process.env.C_NPM_REGISTRY } : {}),
    ...env,
  };
  const args = ['--die-with-parent', '--tmpfs', '/', '--ro-bind', '/usr', '/usr', '--ro-bind', '/etc', '/etc',
    ...['bin', 'sbin', 'lib', 'lib64'].flatMap((item) => ['--symlink', `usr/${item}`, `/${item}`]),
    '--dev', '/dev', '--proc', '/proc', '--dir', '/tmp', '--ro-bind', old, old,
    ...(existsSync(kit) ? ['--ro-bind', kit, kit] : []), '--bind', root, root,
    '--chdir', project, '--clearenv', ...Object.entries(fullEnv).flatMap(([key, value]) => ['--setenv', key, value]),
    ...command.map((item) => item.replace('{port}', String(port)))];
  const child = spawn(['bwrap', ...args], { env: { PATH: process.env.PATH ?? '' },
    stdout: Bun.file(path.join(dir, 'log.txt')), stderr: Bun.file(path.join(dir, 'err.txt')) });
  children.push(child);
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 400; i += 1) {
    if (child.exitCode !== null) break;
    const login = await fetch(`${url}/auth/session`, { method: 'POST', body: JSON.stringify({ password }),
      headers: { origin: url, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' } }).catch(() => null);
    if (login?.ok) {
      const cookie = login.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');
      return { name, url, cookie, dir, port };
    }
    await Bun.sleep(100);
  }
  throw new Error(`${name} did not start:\n${await Bun.file(path.join(dir, 'log.txt')).text()}\n${await Bun.file(path.join(dir, 'err.txt')).text()}`);
}

const stop = async () => {
  for (const child of children) child.kill('SIGTERM');
  await Promise.race([Promise.all(children.map((child) => child.exited)), Bun.sleep(3000)]);
  for (const child of children) child.kill('SIGKILL');
  stub.stop();
  rmSync(root, { recursive: true, force: true });
  rmSync(statePath, { force: true });
};
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => stop().then(() => process.exit(0)));
try {
  const servers = [];
  servers.push(await start('old', ['/usr/bin/node', path.join(old, 'packages/web/build/bin/cli.js'), 'serve', '--foreground', '--host', '127.0.0.1', '--port', '{port}'], {
    OPENCHAMBER_UI_PASSWORD: password, OPENCHAMBER_DIST_DIR: dist,
  }));
  servers.push(await start('blood', [path.join(place, 'libexec/server'), '--port', '{port}'], {
    LD_LIBRARY_PATH: `${place}/libexec/lib:${kit}`, OPENCHAMBER_LOCAL_PERSISTENT: '1', OPENCHAMBER_LOCAL_CLI_UI: '1',
    OPENCHAMBER_LOCAL_SERVER_ID: 'parity-server', OPENCHAMBER_LOCAL_DIRECTORY: project, OPENCHAMBER_LOCAL_UI_PASSWORD: password,
    OPENCHAMBER_LOCAL_TOKEN: randomBytes(32).toString('hex'), OPENCHAMBER_LOCAL_DIST: dist,
  }));
  writeFileSync(statePath, JSON.stringify({ old, root, password, dist, servers, project, stub: stub.port }, null, 2));
  console.log(`state ${statePath} root ${root}`);
} catch (error) {
  console.error(String(error));
  await stop();
  process.exit(1);
}

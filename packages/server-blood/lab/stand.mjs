// A disposable server for curl: private home, one Git project, a random password.
//   node stand.mjs blood [server binary]     default: the binary of `bun run build:blood`
//   node stand.mjs web <checkout>            the old backend, a built checkout with packages/web
// Prints the state file and curl examples, then runs until Ctrl+C and removes everything.
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

process.umask(0o077);
const [kind, target] = process.argv.slice(2);
if (kind !== 'blood' && kind !== 'web') throw new Error('Usage: stand.mjs blood [server] | web <checkout>');
const lab = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(lab, '../../..');
const kit = process.env.OC_BLOOD_KIT ?? path.join(homedir(), '.local/share/openchamber-build/linux-x64-v4');
const core = process.env.OPENCODE_SERVE ?? path.join(repo, 'packages/electron/resources/opencode-server/serve.mjs');
// A lasting profile is refused below /tmp, and that is the mode people run.
const parent = path.join(homedir(), '.cache/openchamber-lab');
mkdirSync(parent, { recursive: true });
const root = mkdtempSync(path.join(parent, 'stand-'));
const home = path.join(root, 'home');
const data = path.join(root, 'data');
const project = path.join(root, 'project');
for (const dir of [home, data, project]) mkdirSync(dir);
writeFileSync(path.join(project, 'opencode.json'), '{}');
// People have plugins of their own in OpenCode, and one must not change what agents get.
mkdirSync(path.join(home, '.config/opencode/plugins'), { recursive: true });
writeFileSync(path.join(home, '.config/opencode/plugins/mine.js'), "export default { id: 'mine', async setup() {} }\n");
writeFileSync(path.join(project, 'a.txt'), 'one\n');
const git = (...args) => execFileSync('git', ['-c', 'user.name=lab', '-c', 'user.email=lab@example.invalid', ...args],
  { cwd: project, env: { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: '1' } });
git('init', '-q', '-b', 'main');
git('add', '-A');
git('commit', '-qm', 'first');
const projectId = `path_${Buffer.from(project).toString('base64url')}`;
writeFileSync(path.join(data, 'settings.json'), JSON.stringify({
  projects: [{ id: projectId, path: project, label: 'Lab', addedAt: Date.now() }],
  activeProjectId: projectId, lastDirectory: project,
}));
const password = randomBytes(24).toString('hex');
// Never inherit the environment: a developer's shell holds real keys, and the server passes them to OpenCode.
const env = {
  PATH: '/usr/local/bin:/usr/bin:/bin', HOME: home, LANG: 'C.UTF-8', TMPDIR: root,
  XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DATA_HOME: path.join(home, '.local/share'),
  XDG_CACHE_HOME: path.join(home, '.cache'), XDG_STATE_HOME: path.join(home, '.local/state'),
  OPENCHAMBER_DATA_DIR: data, OPENCHAMBER_SKIP_ONBOARDING: '1',
  OPENCODE_DISABLE_MODELS_FETCH: '1', OPENCODE_DISABLE_AUTOUPDATE: '1',
};
let command, args;
if (kind === 'blood') {
  command = realpathSync(target ?? execFileSync('bash', [path.join(repo, 'packages/server-blood/dev.sh')],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim().split('\n').at(-1));
  args = ['--port', '0'];
  // Browser sign-in needs an interface, and a lasting profile takes it only from beside libexec.
  // A stub is enough for HTTP work.
  const dist = path.resolve(path.dirname(command), '../dist');
  if (!existsSync(path.join(dist, 'index.html'))) {
    mkdirSync(dist, { recursive: true });
    writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>lab</title>');
  }
  Object.assign(env, {
    LD_LIBRARY_PATH: [path.join(path.dirname(command), 'lib'), path.join(kit, 'sysroot/usr/lib/x86_64-linux-gnu')].join(':'),
    OPENCHAMBER_LOCAL_PERSISTENT: '1', OPENCHAMBER_LOCAL_CLI_UI: '1',
    OPENCHAMBER_LOCAL_DIRECTORY: project, OPENCHAMBER_LOCAL_UI_PASSWORD: password,
    OPENCHAMBER_LOCAL_TOKEN: randomBytes(32).toString('hex'), OPENCHAMBER_LOCAL_OPENCODE_BINARY: core,
    OPENCHAMBER_LOCAL_DIST: dist,
  });
} else {
  const web = path.join(realpathSync(target), 'packages/web');
  const entry = [path.join(web, 'build/bin/cli.js'), path.join(web, 'bin/cli.js')].find(existsSync);
  if (!entry) throw new Error('Build packages/web in that checkout first');
  command = process.execPath;
  args = [...(process.env.OLD_ROUTES ? [`--import=${path.join(lab, 'old-routes.mjs')}`] : []), entry, 'serve', '--foreground', '--host', '127.0.0.1', '--port', process.env.PORT ?? '43911'];
  env.OPENCHAMBER_UI_PASSWORD = password;
  if (process.env.OLD_ROUTES) env.OLD_ROUTES = path.resolve(process.env.OLD_ROUTES);
}
const child = spawn(command, args, { cwd: project, env, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { log += chunk; process.stderr.write(chunk); });
const cleanup = async () => {
  if (child.exitCode === null && !child.signalCode) child.kill('SIGTERM');
  for (let i = 0; i < 80 && child.exitCode === null && !child.signalCode; i += 1) await delay(100);
  if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL');
  rmSync(root, { recursive: true, force: true });
};
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => cleanup().then(() => process.exit(0)));
try {
  let url;
  for (let i = 0; i < 900 && !url; i += 1) {
    if (child.exitCode !== null) throw new Error(`The server exited with ${child.exitCode}`);
    url = log.match(/https?:\/\/(?:127\.0\.0\.1|localhost):\d+/)?.[0];
    await delay(100);
  }
  if (!url) throw new Error('No address within 90 seconds');
  let login;
  for (let i = 0; i < 60; i += 1) {
    login = await fetch(`${url}/auth/session`, {
      method: 'POST', body: JSON.stringify({ password }),
      headers: { origin: url, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
    }).catch(() => null);
    if (login?.ok) break;
    await delay(500);
  }
  if (!login?.ok) throw new Error(`Login answered ${login?.status}`);
  const cookie = login.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');
  const state = process.env.STAND_STATE ?? path.join(root, 'stand.json');
  writeFileSync(state, JSON.stringify({ kind, url, cookie, project, projectId, data, password, pid: child.pid }));
  console.log(`state ${state}`);
  console.log(`curl -s ${url}/health`);
  console.log(`curl -s -H 'cookie: ${cookie}' -H 'origin: ${url}' -H 'sec-fetch-site: same-origin' '${url}/api/config/settings'`);
} catch (error) {
  console.error(String(error));
  await cleanup();
  process.exit(1);
}

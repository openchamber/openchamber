import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const [server, deps] = process.argv.slice(2).map(item => fs.realpathSync(item));
const express = createRequire(path.join(deps, 'package.json'))('express');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oc self-update '));
const bin = path.join(root, 'bin');
const calls = path.join(root, 'calls');
const installed = path.resolve(server, '../..');
const systemPath = '/usr/bin:/bin';
fs.mkdirSync(bin);
fs.writeFileSync(calls, '');
const tool = (name, body) => fs.writeFileSync(path.join(bin, name), `#!/bin/bash\n${body}\n`, { mode: 0o755 });
const recording = `{ printf '%s\\0' "$(basename "$0")" "\${OPENCHAMBER_UI_PASSWORD-}" "$@"; printf '\\1'; } >> '${calls}'`;
tool('sh', `${recording}\nexit \${FAKE_EXIT:-0}`);
fs.copyFileSync(path.join(bin, 'sh'), path.join(bin, 'cmd.exe'));
tool('systemd-run', `${recording}\necho 'Running as unit: proof.service' >&2\nexit \${FAKE_JOB:-1}`);
tool('systemctl', 'case "$*" in *MainPID*) echo "$FAKE_PID" ;; *) echo inactive ;; esac');
tool('supervisorctl', `${recording}\necho "$FAKE_PID"`);
tool('npm', 'case "$*" in --version) echo 11.0.0 ;; "prefix -g") echo /opt/npm ;; "root -g") echo /opt/npm/lib/node_modules ;; esac');

const registry = createServer((req, res) => {
  const answer = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (req.url.startsWith('/v1')) return answer(404, {});
  if (req.url === '/models') return answer(200, { a: { id: 'a', models: { x: { id: 'x' }, y: { id: 'y' } } }, b: { id: 'b', models: { z: { id: 'z' } } } });
  if (req.url.endsWith('/broken')) return answer(500, {});
  const required = process.env.FAKE_ENGINE;
  if (/\/2\.99\.0$/.test(req.url)) return answer(200, { engines: required ? { opencode: `>=${required}` } : {} });
  answer(200, { 'dist-tags': { latest: process.env.FAKE_LATEST } });
}).listen(0, '127.0.0.1');
await once(registry, 'listening');
const local = `http://127.0.0.1:${registry.address().port}`;
const home = path.join(root, 'home');
fs.mkdirSync(home);
for (const name of Object.keys(process.env)) delete process.env[name];
Object.assign(process.env, {
  HOME: home, PATH: `${bin}:${systemPath}`, npm_config_registry: local, OPENCHAMBER_UPDATE_API_URL: `${local}/v1`, OPENCHAMBER_PACKAGE_MANAGER: 'npm',
  DO_NOT_TRACK: '1', FAKE_LATEST: '2.99.0', FAKE_ENGINE: '', FAKE_JOB: '1', FAKE_PID: '4242', OPENCHAMBER_DATA_DIR: path.join(root, 'profile'),
});
for (const name of ['log', 'warn', 'error']) console[name] = () => {};
const { fetch: request } = globalThis;
globalThis.fetch = async (input, options) => {
  if (new URL(input instanceof Request ? input.url : input).hostname !== '127.0.0.1') throw new TypeError('This check stays offline');
  return request(input, options);
};
const load = name => import(path.join(server, `lib/self-update/${name}.js`));
const { registerOpenChamberRoutes } = await load('openchamber-routes');
const { openRetainedRelease, releaseTree } = await load('retained-release');
const { createReleaseLock } = await load('release-lock');
const { createSystemdUpdate } = await load('systemd-install');
const { readUpdateShells, shellUpdateError } = await load('shells');

const prefix = path.resolve(installed, '../../../..');
const { version } = JSON.parse(fs.readFileSync(path.join(installed, 'package.json'), 'utf8'));
const clean = text => text.replaceAll(`"currentVersion":"${version}"`, '"currentVersion":"INSTALLED"').replaceAll(root, 'ROOT').replaceAll(installed, 'PACKAGE').replaceAll(path.dirname(installed), 'SCOPE').replaceAll(` --prefix ${prefix}`, '')
  .replace(/globalNodeModulesRoot=[^\\]+/g, 'globalNodeModulesRoot=ROOT')
  .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'TIME').replace(/\b1[789]\d{11}\b/g, 'STAMP').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, 'UUID');
const report = (name, value) => process.stdout.write(`${clean(JSON.stringify([name, value ?? null]))}\n`);
const recorded = () => fs.readFileSync(calls, 'utf8').split('\u0001').filter(Boolean).map(call => call.split('\0').slice(0, -1));
const wait = async test => {
  for (let i = 0; i < 400 && !test(); i++) await new Promise(resolve => { setTimeout(resolve, 10); });
  return test();
};
let sequence = 0;

async function host({ env = {}, stored, platform = 'linux', uid = 1000, exec = '/usr/bin/node', container = false, plist = false, shells = 'idle',
  openCode = '2.6.7', hub = false, updater, cliEntry = '/opt/openchamber/cli.js', shutdown = async () => {}, dataName = `data-${++sequence}` } = {}) {
  const data = path.join(root, dataName);
  fs.mkdirSync(path.join(data, 'run'), { recursive: true });
  const app = express();
  const listener = app.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  if (stored !== undefined) fs.writeFileSync(path.join(data, 'run', `openchamber-${port}.json`), JSON.stringify(stored).replaceAll('"PORT"', port));
  const exits = [];
  registerOpenChamberRoutes(app, {
    fs: { ...fs, existsSync: file => file === '/.dockerenv' ? container : String(file).endsWith('dev.openchamber.web.plist') ? plist : fs.existsSync(file) },
    os: { homedir: () => home }, path, server: listener, openchamberVersion: '2.50.0', openchamberDataDir: data, desktopUpdater: updater,
    process: { env: { PATH: `${bin}:${systemPath}`, FAKE_PID: process.env.FAKE_PID, ...env }, platform, execPath: exec, pid: 4242, getuid: () => uid, exit: code => exits.push(code) },
    readUpdateShells: async () => shells, modelsDevApiUrl: `${local}/models`, modelsMetadataCacheTtl: 0, fetchFreeZenModels: async () => [{ id: 'free' }],
    getOpenCodeCompatibility: async () => ({ version: openCode }), gracefulShutdown: shutdown, isHubCaller: async () => hub, cliEntry,
  });
  const ask = async (url, options) => {
    const answer = await fetch(`http://127.0.0.1:${port}/api/${url}`, options);
    return { status: answer.status, cache: answer.headers.get('cache-control'), type: answer.headers.get('content-type'),
      body: JSON.parse((await answer.text()).replaceAll(String(port), 'PORT')) };
  };
  const scrub = value => JSON.parse(JSON.stringify(value).replaceAll(String(port), 'PORT'));
  return { ask, data, exits, scrub, check: (query = '') => ask(`openchamber/update-check?appType=web${query}`),
    install: () => ask('openchamber/update-install', { method: 'POST' }), close: () => { listener.closeAllConnections(); listener.close(); } };
}

const systemd = { INVOCATION_ID: 'x', MANAGERPID: '1' };
const supervisor = { SUPERVISOR_ENABLED: ' 1 ', SUPERVISOR_PROCESS_NAME: "open'chamber", SUPERVISOR_GROUP_NAME: 'apps', SUPERVISOR_SERVER_URL: 'unix:///run/s.sock' };
const daemon = { launchMode: 'daemon', port: 'PORT' };
const launches = {
  daemon: { stored: daemon },
  noRecord: {},
  oddRecord: { stored: [] },
  nullRecord: { stored: null },
  hostAndApi: { stored: { ...daemon, host: "0.0.0.0'x", apiOnly: true, uiPassword: "p'%w" } },
  badHost: { stored: { ...daemon, host: 7 } },
  foreground: { stored: { launchMode: 'foreground', port: 'PORT' } },
  systemd: { stored: { launchMode: 'foreground' }, env: { ...systemd, NPM_CONFIG_PREFIX: '/opt/x y', HOME: '/home/u' } },
  systemdNamed: { stored: { launchMode: 'foreground' }, env: { ...systemd, OPENCHAMBER_SYSTEMD_UNIT: ' oc@wsl.service ' } },
  systemdUnsafe: { stored: { launchMode: 'foreground' }, env: { ...systemd, OPENCHAMBER_SYSTEMD_UNIT: 'a.service; id' } },
  systemdSystem: { stored: { launchMode: 'foreground' }, env: { INVOCATION_ID: 'x' } },
  systemdRoot: { stored: { launchMode: 'foreground' }, env: { INVOCATION_ID: 'x' }, uid: 0 },
  systemdBusy: { stored: { launchMode: 'foreground' }, env: systemd, shells: 'busy' },
  systemdUnknown: { stored: { launchMode: 'foreground' }, env: systemd, shells: 'unknown' },
  systemdContainer: { stored: { launchMode: 'foreground' }, env: systemd, container: true },
  systemdContainerOther: { stored: { launchMode: 'foreground' }, env: { ...systemd, FAKE_PID: '7' }, container: true },
  supervisor: { env: supervisor },
  supervisorContainer: { env: supervisor, container: true },
  supervisorOther: { env: { ...supervisor, FAKE_PID: '9' } },
  supervisorSpace: { env: { ...supervisor, SUPERVISOR_PROCESS_NAME: 'a b' } },
  container: { stored: daemon, env: { container: 'docker' } },
  containerVariable: { stored: daemon, env: { CONTAINER: 'yes' } },
  launchd: { platform: 'darwin', plist: true, stored: { launchMode: 'foreground', host: 7 }, env: { XPC_SERVICE_NAME: 'dev.openchamber.web' } },
  launchdForeign: { platform: 'darwin', plist: true, stored: { launchMode: 'foreground' } },
  windows: { platform: 'win32', exec: 'C:\\Program Files\\node "x".exe', cliEntry: 'C:\\a%b\\(c) & d^\\cli.js', stored: { ...daemon, host: '1"2', uiPassword: 'p%w' }, env: { ComSpec: path.join(bin, 'cmd.exe') } },
  openCodeOld: { stored: daemon, engine: '2.7.0' },
  openCodeOldContainer: { stored: daemon, engine: '2.7.0', container: true },
  openCodeUnknown: { stored: { launchMode: 'foreground' }, engine: '2.7.0', openCode: null },
  current: { stored: daemon, latest: '2.50.0' },
  registryDown: { stored: daemon, registry: 'http://127.0.0.1:9' },
  hub: { stored: daemon, hub: true },
  hubEnterprise: { stored: daemon, hub: true, global: { OPENCHAMBER_ENTERPRISE_MODE: '1' } },
  desktopMissing: { env: { OPENCHAMBER_RUNTIME: 'desktop' } },
};
for (const [name, { engine = '', latest = '2.99.0', registry: address = local, global = {}, ...options }] of Object.entries(launches)) {
  Object.assign(process.env, { FAKE_ENGINE: engine, FAKE_LATEST: latest, npm_config_registry: address, ...global });
  const order = [];
  const app = await host({ ...options, shutdown: async () => { order.push(recorded().length ? 'started first' : 'closed first'); } });
  report(`${name} shells`, await app.ask('openchamber/update-shells'));
  report(`${name} check`, await app.check());
  fs.writeFileSync(calls, '');
  const answer = await app.install();
  report(`${name} install`, answer);
  if (answer.status === 200) {
    const own = ['cli', 'service'].includes(answer.body.restartManager);
    await wait(() => own ? app.exits.length : recorded().some(([command]) => command === 'sh' || command === 'systemd-run'));
    if (!own) await wait(() => fs.existsSync(path.join(app.data, 'update-install.failed')) || answer.body.restartManager === 'supervisor');
    report(`${name} commands`, app.scrub(recorded()));
    report(`${name} end`, { exits: app.exits, order: order.at(-1) });
    report(`${name} files`, app.scrub(Object.fromEntries(['update-install.log', 'update-install.cmd', 'update-install.failed']
      .map(file => [file, fs.existsSync(path.join(app.data, file)) && fs.readFileSync(path.join(app.data, file), 'utf8')]))));
    report(`${name} status`, await app.check('&updateStatus=true').catch(() => 'listener closed'));
  }
  app.close();
  for (const key of Object.keys(global)) delete process.env[key];
}
Object.assign(process.env, { FAKE_ENGINE: '', FAKE_LATEST: '2.99.0', npm_config_registry: local });

for (const [name, updater] of Object.entries({
  offered: { check: async () => ({ available: true, version: '9' }), install: async () => ({ available: true, version: '9' }), restart: async () => { throw new Error('refused'); } },
  none: { check: async () => ({ available: false }), install: async () => null, restart: async () => {} },
  remote: { check: async () => { throw new Error('lookup'); }, install: async () => ({ available: true, installBlocked: 'desktop-host' }), restart: async () => {} },
})) {
  const app = await host({ env: { OPENCHAMBER_RUNTIME: 'desktop' }, updater });
  report(`desktop ${name}`, [await app.check(), await app.install(), await app.check('&updateStatus=true'), await app.check()]);
  app.close();
}
{
  const app = await host({ stored: daemon });
  for (const query of ['', '?appType=vscode&platform=linux', '?appType=mobile-capacitor&platform=ios&currentVersion=2.0.0', '?appType=web&currentVersion=%203.0.0%20&reportUsage=NO',
    '?appType=web&appType=x', '?appType=web&currentVersion=2.99.0']) report(`check ${query}`, await app.ask(`openchamber/update-check${query}`));
  for (const query of ['', '?version=1', '?version=2.12.1&since=x']) report(`notes ${query}`, await app.ask(`openchamber/release-notes${query}`));
  for (const query of ['', '?provider=a', '?model=z&provider=b', '?model=none']) report(`models ${query}`, await app.ask(`openchamber/models-metadata${query}`));
  report('zen', await app.ask('zen/models'));
  app.close();
}
for (const env of [{}, { OPENCHAMBER_SKIP_ONBOARDING: '1' }, { OPENCHAMBER_SKIP_ONBOARDING: '0', OPENCHAMBER_ELECTRON_DEV: '1' }, { OPENCHAMBER_ALLOW_DEV_ORIGINS: '1' }]) {
  const app = await host({ env });
  report('policy', (await app.ask('openchamber/enterprise-policy')).body.skipOnboarding);
  app.close();
}

const words = ['', 'usr', 'global', '5', 'v11', 'v', '5x', 'abc', '.pnpm', 'node_modules', '@openchamber', 'web', 'web@1'];
let seed = 7;
const random = limit => { seed = seed * 48271 % 2147483647; return seed % limit; };
const digest = createHash('sha256');
for (let i = 0; i < 20000; i++) {
  const file = `/${Array.from({ length: random(9) }, () => words[random(words.length)]).join('/')}`;
  for (const manager of ['npm', 'pnpm', 'yarn', 'bun']) digest.update(`${releaseTree(file, manager)}\n`);
}
report('trees', digest.digest('hex'));
for (const folder of ['/plain/web', "/it's here/web", '/$HOME/`id`/web', '/юні код/web', '/a;b&c/web']) {
  const { installScript, discardPreviousScript } = openRetainedRelease(folder, 'npm');
  report(`scripts ${folder}`, [installScript('2.0.0', "npm install 'x y'"), discardPreviousScript]);
}
const make = version => `rm -rf "$T" && mkdir "$T" && echo ${version} > "$T/v"`;
for (const [name, command, act] of [
  ['installed', make(2), release => [release.isReady('2'), release.isReady('3'), release.activate('2')]],
  ['restored', `${make(2)} && false`, release => [release.isReady('2')]],
  ['returned', make(2), release => [release.activate('2'), release.deactivate('2'), release.isReady('2')]],
  ['killed', `${make(2)} && kill -9 $$`, release => [release.isReady('2'), release.recover()]],
  ['discarded', make(2), release => [release.activate('2'), release.discardPrevious()]],
]) {
  const folder = path.join(root, `it's ${name}`, 'web');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'v'), '1\n');
  const release = openRetainedRelease(folder, 'npm');
  const run = spawnSync('/bin/sh', ['-c', release.installScript('2', command)], { env: { PATH: systemPath, T: folder } });
  const steps = act(release);
  report(`release ${name}`, [run.status, run.signal, steps, fs.readFileSync(path.join(folder, 'v'), 'utf8'), fs.readdirSync(path.dirname(folder)).sort()]);
}

const lockPath = path.join(root, 'lock');
const lock = createReleaseLock(lockPath);
report('lock free', [lock.acquire(), createReleaseLock(lockPath).acquire()]);
lock.assignUnit(['--user'], 'job');
report('lock owner', (({ pid, unitArgs, ...rest }) => [pid === process.pid, unitArgs, Object.keys(rest)])(JSON.parse(fs.readFileSync(lockPath, 'utf8'))));
lock.release();
const holder = spawn(process.execPath, ['--input-type=module', '-e', `
  const { createReleaseLock } = await import(${JSON.stringify(path.join(server, 'lib/self-update/release-lock.js'))});
  console.log(createReleaseLock(${JSON.stringify(lockPath)}).acquire()); setInterval(() => {}, 1000);`], { stdio: ['ignore', 'pipe', 'inherit'] });
report('lock other process', [String((await once(holder.stdout, 'data'))[0]).trim(), lock.acquire()]);
holder.kill('SIGKILL');
await once(holder, 'close');
report('lock after a crash', [lock.acquire(), lock.release()]);
for (const [state, body] of [['active', 'echo active'], ['bus down', 'exit 1'], ['failed', 'echo failed']]) {
  tool('systemctl', body);
  fs.writeFileSync(lockPath, JSON.stringify({ pid: holder.pid, processStart: '1', unitArgs: ['--user', 'job.service'] }));
  report(`lock with unit ${state}`, createReleaseLock(lockPath).acquire());
}
for (const content of ['', '{', '{}', 'null', '[]', '7']) {
  fs.writeFileSync(lockPath, content);
  let taken;
  try { taken = createReleaseLock(lockPath).acquire(); } catch (error) { taken = `${error.name} ${error.message}`; }
  report(`lock content ${content}`, taken);
}
report('lock leftovers', fs.readdirSync(root).filter(name => name.startsWith('lock-')));

tool('systemctl', 'echo inactive');
tool('systemd-run', 'echo "Failed to connect to bus" >&2; exit 1');
{
  const folder = path.join(root, 'job', 'web');
  fs.mkdirSync(folder, { recursive: true });
  const failures = [];
  const update = createSystemdUpdate(async () => 'idle', () => failures.push(1));
  const job = { managerFlags: ['--user'], serviceUnit: 'x.service', serverPid: 1, release: openRetainedRelease(folder, 'npm'), version: '2', command: 'true', environment: [] };
  const refused = await update.start(job).catch(error => error.message);
  await wait(() => !update.isPending());
  report('job refused', [refused, failures, update.getRestartError(), fs.readdirSync(path.dirname(folder))]);
}

for (const state of ['idle', 'busy', 'unknown', 'other']) report(`shell error ${state}`, shellUpdateError(state));
let shellData = [];
const core = createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const body = url.pathname === '/api/debug/location' ? [{ directory: '/a' }, { directory: '/b c' }] : url.pathname === '/api/info' ? { pid: process.pid }
    : { data: url.searchParams.get('location[directory]') === '/b c' ? shellData : [] };
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}).listen(0, '127.0.0.1');
await once(core, 'listening');
const source = (state, skipStart = false) => ({ skipStart, state: { openCodeProcess: { pid: process.pid }, isOpenCodeReady: true, ...state },
  buildOpenCodeUrl: () => `http://127.0.0.1:${core.address().port}/`, getOpenCodeAuthHeaders: () => ({}) });
for (const [name, state, data] of [['idle', {}, []], ['running', {}, [{ status: 'running' }]], ['finished', {}, [{ status: 'exited' }]], ['odd', {}, null],
  ['external', { isExternalOpenCode: true }], ['starting', { isOpenCodeReady: false }], ['restarting', { isRestartingOpenCode: true }], ['gone', { openCodeProcess: null }],
  ['foreign', { openCodeProcess: { pid: holder.pid } }, []]]) {
  shellData = data;
  report(`shells ${name}`, await readUpdateShells(source(state)));
}
report('shells skipped', await readUpdateShells(source({}, true)));
shellData = [];
const pty = spawn(process.execPath, ['-e', `process.title = 'opencode-pty';
  require('node:child_process').spawn('cat', { stdio: ['pipe', 'ignore', 'ignore'] }).once('spawn', () => process.stdout.write('ready')); process.stdin.resume().once('end', () => process.exit());`]);
await once(pty.stdout, 'data');
report('shells outliving', await readUpdateShells(source({})));
pty.stdin.end();
await once(pty, 'close');

core.close();
registry.close();
fs.rmSync(root, { recursive: true, force: true });
process.exit(0);

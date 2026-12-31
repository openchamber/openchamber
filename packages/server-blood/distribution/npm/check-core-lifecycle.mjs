import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

const self = fileURLToPath(import.meta.url);
const secret = 'fixture-ui-password';
const pause = ms => new Promise(done => setTimeout(done, ms));
const alive = pid => {
  try {
    if (process.platform === 'linux' && /\) [ZX] /.test(readFileSync(`/proc/${pid}/stat`, 'utf8'))) return false;
    process.kill(pid, 0);
    return true;
  } catch { return false; }
};
const until = async (ready, what) => {
  for (let i = 0; i < 200; i++) {
    if (await ready()) return;
    await pause(50);
  }
  throw new Error(`Timed out: ${what}`);
};
const serverDirectory = root => existsSync(join(root, 'build/server')) ? join(root, 'build/server') : root;

const fixture = `
  const { appendFileSync, readFileSync } = require('node:fs');
  const root = __dirname;
  const mode = readFileSync(root + '/mode', 'utf8');
  if (process.argv.includes('--version')) { console.log(mode === 'old-cli' ? 'opencode v1.18.2' : 'opencode v2.7.0'); process.exit(0); }
  const pids = root + '/pids';
  appendFileSync(pids, process.pid + '\\n');
  if (mode === 'exits') { console.log('starting'); console.error('token=abc123 is wrong'); process.exit(3); }
  if (mode === 'silent') setInterval(() => {}, 1000);
  else {
    const port = Number(process.argv.at(-1)), host = process.argv.at(-3);
    const expected = 'Basic ' + Buffer.from('opencode:' + process.env.OPENCODE_PASSWORD).toString('base64');
    require('node:http').createServer((req, res) => {
      if (req.headers.authorization !== expected) return res.writeHead(401).end();
      const answer = readFileSync(root + '/answer', 'utf8');
      if (answer === 'hang') return;
      if (answer === 'reset') return req.socket.resetAndDestroy();
      if (answer === 'text') return res.end('not json');
      if (/^\\d{3}$/.test(answer)) return res.writeHead(Number(answer)).end();
      res.writeHead(200, { 'content-type': 'application/json' });
      if (req.url === '/api/environment') return res.end(JSON.stringify(process.env));
      if (req.url === '/api/agent') return res.end(JSON.stringify({ data: [{ id: 'build' }] }));
      res.end(JSON.stringify({ version: answer === 'v1' ? '1.18.2' : '2.7.0' }));
    }).listen(port, host, () => {
      const child = require('node:child_process').spawn(process.execPath, ['-e',
        (mode === 'polite' ? '' : "process.on('SIGTERM', () => {}); ") + "process.stdout.write('ready'); setInterval(() => {}, 1000)"], { stdio: ['ignore', 'pipe', 'ignore'] });
      child.stdout.once('data', () => {
        appendFileSync(pids, child.pid + '\\n');
        console.log('server listening on http://' + host + ':' + port);
        console.error('Authorization: Bearer abc123 https://user:pass@example.com/?api_key=abc123');
      });
    });
  }
`;

async function load(server) {
  const at = name => import(pathToFileURL(join(server, 'lib/opencode', `${name}.js`)));
  const [{ createOpenCodeLifecycleRuntime }, registry, network] = await Promise.all(
    ['lifecycle', 'managed-process-registry', 'network-runtime'].map(at));
  assert.equal(createOpenCodeLifecycleRuntime.length, 1);
  return { create: createOpenCodeLifecycleRuntime, registry, network };
}

function stand(api, root, overrides = {}) {
  const log = [];
  const state = { openCodeWorkingDirectory: root, openCodePort: null, openCodeBaseUrl: null, openCodeProcess: null, isOpenCodeReady: false,
    isExternalOpenCode: false, isShuttingDown: false, expressApp: null, healthCheckInterval: null, currentRestartPromise: null };
  let password = 'fixture-child';
  const { env = {}, ...rest } = overrides;
  const headers = () => ({ Authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}` });
  const network = api.network.createOpenCodeNetworkRuntime({ state, configuredOpenCodeHostname: '127.0.0.1', getOpenCodeAuthHeaders: headers });
  const runtime = api.create({
    state,
    env: { ENV_CONFIGURED_OPENCODE_PORT: null, ENV_CONFIGURED_OPENCODE_HOSTNAME: '127.0.0.1', ...env },
    syncToHmrState: () => {}, syncFromHmrState: () => {},
    getOpenCodeAuthHeaders: headers, buildOpenCodeUrl: network.buildOpenCodeUrl, waitForReady: network.waitForReady,
    applyOpencodeBinaryFromSettings: async options => { log.push(['settings', options ?? null]); return null; },
    ensureOpencodeCliEnv: () => process.execPath, ensureLocalOpenCodeServerPassword: async () => password,
    resolveManagedOpenCodeLaunchSpec: binary => ({ binary, args: [join(root, 'opencode.cjs')] }),
    setOpenCodePort: port => { state.openCodePort = port; }, setupProxy: () => log.push(['proxy']), clearResolvedOpenCodeBinary: () => log.push(['clear']),
    managedProcessRegistry: api.registry.createWebManagedProcessRegistry(join(root, 'data'), {}, {}),
    diagnosticJournal: { record: (event, details) => log.push(['journal', event, details ?? null]) },
    onOpenCodeRestarted: () => log.push(['restarted']), managedStartupTimeoutMs: 5000,
    topUpV1SessionMigration: async ({ env: given }) => {
      log.push(['import', Object.values(given).filter(value => value?.includes(secret)).length === 0]);
      return { status: 'skipped', missing: 0, imported: 0, reason: 'no-database' };
    },
    ...rest,
  });
  const ask = async path => (await fetch(network.buildOpenCodeUrl(path, ''), { headers: headers() })).json();
  return { state, runtime, log, ask, setPassword: value => { password = value; } };
}

const pidsOf = root => existsSync(join(root, 'pids')) ? readFileSync(join(root, 'pids'), 'utf8').trim().split('\n').map(Number) : [];
const records = root => existsSync(join(root, 'data')) ? readdirSync(join(root, 'data'), { recursive: true }).filter(name => name.endsWith('.json')).length : 0;
const stopped = async root => {
  await until(() => !pidsOf(root).some(alive), 'every fixture process to stop');
  return { started: pidsOf(root).length, orphans: 0, records: records(root) };
};
const failure = async promise => promise.then(() => 'no error', error => `${error.name}: ${error.message}`);

const scenarios = {
  async start(api, root) {
    const { state, runtime, log, ask } = stand(api, root, {
      getUserEnvironment: () => ({ FIXTURE_USER: 'user', PATH: '/user/bin', OpenChamber_UI_Password: secret }),
      getManagedOpenCodeEnv: async () => ({ OPENCHAMBER_AGENT_TOOL_URL: 'http://127.0.0.1:1/tool', PATH: '/ignored' }),
      getManagedOpenCodeShellEnvSnapshot: () => ({ FIXTURE_SHELL: 'shell', FIXTURE_USER: 'shell' }), buildManagedOpenCodePath: () => '/managed/bin',
    });
    const server = await runtime.startOpenCode();
    const env = await ask('/api/environment');
    const leaked = Object.keys(env).filter(name => /^openchamber_ui_password(_file)?$/i.test(name) || env[name].includes(secret));
    const facts = { methods: Object.entries(runtime).map(([name, method]) => `${name}/${method.length}`).sort(), ready: state.isOpenCodeReady, samePort: server.url === `http://127.0.0.1:${state.openCodePort}`, records: records(root),
      launch: runtime.getManagedOpenCodeLaunch().args, shared: runtime.sharesLocalFilesystem(), preflight: await runtime.getManagedOpenCodePreflight(),
      diagnostics: { ...state.lastOpenCodeLaunchDiagnostics, launchedAt: null },
      env: Object.fromEntries(['FIXTURE_USER', 'FIXTURE_SHELL', 'PATH', 'OPENCODE_CLIENT', 'OPENCODE_PASSWORD', 'OPENCODE_SERVER_PASSWORD', 'ARGV0', 'LD_LIBRARY_PATH',
        'OPENCODE_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY', 'OPENCHAMBER_PLUGIN_KEY_FILE',
        'OPENCHAMBER_AGENT_TOOL_URL', 'HTTPS_PROXY', 'NO_PROXY'].map(name => [name, env[name] ?? null])) };
    await runtime.waitForOpenCodeReady();
    await runtime.waitForAgentPresence('build', 2000, 20);
    facts.absent = await failure(runtime.waitForAgentPresence('missing', 100, 20));
    await Promise.all([server.close(), server.close()]);
    return { ...facts, exit: [server.exitCode, server.signalCode], stderr: server.stderrTail, log, stopped: await stopped(root), leaked };
  },
  async restart(api, root) {
    const { state, runtime, log } = stand(api, root, { getActiveSessionCount: () => 2 });
    await runtime.bootstrapOpenCodeAtStartup();
    const first = state.openCodeProcess.pid;
    const order = [];
    const results = await Promise.all([runtime.restartOpenCode('first'), runtime.restartOpenCode('second')]);
    const second = state.openCodeProcess.pid;
    await runtime.restartOpenCode('stopped task', { whileStopped: async () => { order.push(alive(second)); } });
    const task = await failure(runtime.restartOpenCode('failed task', { whileStopped: async () => { throw new Error('task failed'); } }));
    const ready = state.isOpenCodeReady;
    const refreshed = await runtime.refreshOpenCodeAfterConfigChange('fixture', { agentName: 'build' });
    process.kill(state.openCodeProcess.pid, 'SIGKILL');
    const crashed = state.openCodeProcess.pid;
    await until(() => !alive(crashed) && state.openCodeProcess.signalCode, 'the crash');
    await Promise.all([runtime.triggerHealthCheck(), runtime.triggerHealthCheck()]);
    const facts = { results, replaced: first !== second && !alive(first), order, task, ready, refreshed, recovered: state.openCodeProcess.pid !== crashed && state.isOpenCodeReady,
      diagnostics: { ...state.lastOpenCodeRestartDiagnostics, at: null, process: { ...state.lastOpenCodeRestartDiagnostics.process, pid: null } } };
    state.isShuttingDown = true;
    await state.openCodeProcess.close();
    for (const pid of pidsOf(root)) if (alive(pid)) process.kill(pid, 'SIGKILL');
    return { ...facts, afterShutdown: await runtime.restartOpenCode(), log, stopped: await stopped(root) };
  },
  async conflict(api, root) {
    const other = createServer((_, res) => res.end('other')).listen(0, '127.0.0.1');
    await once(other, 'listening');
    const { port } = other.address();
    const { state, runtime, log } = stand(api, root, { env: { ENV_CONFIGURED_OPENCODE_PORT: port } });
    const error = await failure(runtime.startOpenCode());
    const answer = await (await fetch(`http://127.0.0.1:${port}`)).text();
    other.closeAllConnections();
    other.close();
    return { error: error.includes('EADDRINUSE'), answer, port: state.openCodePort, process: state.openCodeProcess, log, stopped: await stopped(root) };
  },
  async failures(api, root) {
    const out = {};
    for (const mode of ['exits', 'silent', 'old-cli']) {
      writeFileSync(join(root, 'mode'), mode);
      const { state, runtime, log } = stand(api, root, { managedStartupTimeoutMs: mode === 'silent' ? 400 : 5000 });
      await runtime.bootstrapOpenCodeAtStartup();
      out[mode] = { error: state.lastOpenCodeError, ready: state.isOpenCodeReady, process: state.openCodeProcess, port: state.openCodePort,
        waiting: state.openCodeNotReadySince > 0, exit: state.lastManagedOpenCodeProcess && { ...state.lastManagedOpenCodeProcess, pid: null },
        retried: runtime.scheduleBootstrapRetry(async () => {}, () => {}), log };
      state.isShuttingDown = true;
    }
    const missing = stand(api, root, { resolveManagedOpenCodeLaunchSpec: () => ({ binary: join(root, 'missing'), args: [] }) });
    out.missing = [await failure(missing.runtime.startOpenCode()), missing.log];
    const skipped = stand(api, root, { env: { ENV_SKIP_OPENCODE_START: true } });
    await skipped.runtime.bootstrapOpenCodeAtStartup();
    out.skipped = [skipped.state.lastOpenCodeError, await failure(skipped.runtime.restartOpenCode()), skipped.log];
    return { ...out, stopped: await stopped(root) };
  },
  async external(api, root) {
    let version = '1.18.2';
    let open = true;
    const other = createServer((req, res) => {
      if (!open) return res.writeHead(503).end();
      const legacy = version.startsWith('1.');
      if (legacy && req.url !== '/global/health') return res.writeHead(404).end();
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ version, healthy: true }));
    }).listen(0, '127.0.0.1');
    await once(other, 'listening');
    const { port } = other.address();
    const env = { ENV_EFFECTIVE_PORT: port, ENV_CONFIGURED_OPENCODE_HOST: { origin: `http://127.0.0.1:${port}`, port } };
    const old = stand(api, root, { env });
    await old.runtime.bootstrapOpenCodeAtStartup();
    const refused = [old.state.lastOpenCodeError, old.state.isExternalOpenCode, old.state.isOpenCodeReady, old.runtime.scheduleBootstrapRetry(async () => {}, () => {})];
    version = '2.7.0';
    const { state, runtime, log } = stand(api, root, { env });
    state.expressApp = {};
    await runtime.bootstrapOpenCodeAtStartup();
    const connected = [state.isExternalOpenCode, state.isOpenCodeReady, runtime.sharesLocalFilesystem(), runtime.getManagedOpenCodeProcessEnv(), await runtime.restartOpenCode()];
    open = false;
    const lost = await failure(runtime.restartOpenCode());
    const stopping = await failure(runtime.restartOpenCode('task', { whileStopped: async () => {} }));
    open = true;
    const refreshed = await runtime.refreshOpenCodeAfterConfigChange('fixture');
    other.closeAllConnections();
    other.close();
    return { refused, connected, lost, stopping, refreshed, log: [old.log, log], stopped: await stopped(root) };
  },
  async health(api, root) {
    let time = 1_700_000_000_000;
    let busy = 0;
    const { state, runtime, log } = stand(api, root, { now: () => time, getActiveSessionCount: () => busy });
    await runtime.bootstrapOpenCodeAtStartup();
    let seed = 7;
    const pick = list => list[(seed = (seed * 1103515245 + 12345) % 2147483648) % list.length];
    const steps = [];
    for (let i = 0; i < 60; i++) {
      const answer = pick(['ok', 'v1', '404', '500', 'text', 'reset', '500', 'hang']);
      writeFileSync(join(root, 'answer'), answer);
      time += pick([100, 1000, 16_000, 16_000, 130_000]);
      busy = pick([0, 0, 1, 2]);
      const pid = state.openCodeProcess.pid;
      const settle = setTimeout(() => writeFileSync(join(root, 'answer'), 'ok'), 350);
      await runtime.triggerHealthCheck();
      clearTimeout(settle);
      steps.push([answer, busy, state.openCodeProcess.pid !== pid, state.lastOpenCodeHealthFailure]);
    }
    state.isShuttingDown = true;
    await state.openCodeProcess.close();
    return { steps, log, stopped: await stopped(root) };
  },
};

const adoption = (api, root) => stand(api, root, {
  ensureLocalOpenCodeServerPassword: async () => 'fixture-child',
  managedAdoption: { appVersion: '2.12.1', configuredPassword: null, callbackUrl: () => 'http://127.0.0.1:1/tool', instanceId: String(process.pid),
    instanceDirectory: () => root, matchesConfig: async () => true, restore: () => {} },
  getManagedOpenCodeEnv: async () => ({ OPENCHAMBER_AGENT_TOOL_URL: 'http://127.0.0.1:1/tool', OPENCHAMBER_AGENT_TOOL_TOKEN: 'a'.repeat(43) }),
});
const desktop = api => ({ ...api, registry: { createWebManagedProcessRegistry: directory =>
  api.registry.createWebManagedProcessRegistry(directory, { OPENCHAMBER_RUNTIME: 'desktop', OPENCHAMBER_DESKTOP_REGISTRY_ID: 'd'.repeat(64) }, { resourcesPath: directory }) } });

async function worker(mode, server, root) {
  const lines = [];
  const api = await load(server);
  const print = value => process.stdout.write(`${JSON.stringify(value)}\n`);
  for (const level of ['log', 'warn', 'error', 'info']) console[level] = (...args) => lines.push([level, ...args]);
  if (mode === 'own') {
    const { runtime, state } = adoption(desktop(api), root);
    await runtime.bootstrapOpenCodeAtStartup();
    print({ pid: state.openCodeProcess?.pid ?? null, port: state.openCodePort, error: state.lastOpenCodeError });
    setInterval(() => {}, 1000);
    return;
  }
  if (mode === 'adopt') {
    const { runtime, state, ask, log } = adoption(desktop(api), root);
    await runtime.bootstrapOpenCodeAtStartup();
    const { pid } = state.openCodeProcess;
    const answer = await ask('/api/info');
    await runtime.triggerHealthCheck();
    const kept = state.openCodeProcess.pid === pid;
    await state.openCodeProcess.close();
    print({ pid, port: state.openCodePort, answer, kept, log, stopped: await stopped(root), lines });
    process.exit(0);
  }
  const result = await scenarios[mode](api, root);
  print({ result, lines });
  process.exit(0);
}

const normalize = (text, root) => text.replaceAll(root, '<root>').replaceAll(realpathSync(root), '<root>').replaceAll(process.execPath, '<node>')
  .replace(/127\.0\.0\.1:\d+/g, '127.0.0.1:<port>').replace(/(allocated port|requested port|on port|from environment:|OpenCode port|address already in use 127[^"]*) \d+/g, '$1 <port>')
  .replace(/("--port",)"\d+"/g, '$1"<port>"').replace(/("port":)\d+/g, '$1"<port>"').replace(/("launchedAt":|"at":)"[^"]+"/g, '$1"<time>"')
  .replace(/("pid":|pid )\d+/g, '$1<pid>').replace(/node:net:\d+|\(node:[^)]*\)|at [^\\]*\\n/g, '');

function prepare() {
  const root = mkdtempSync(join(tmpdir(), 'oc-lifecycle-'));
  for (const name of ['home', 'data']) mkdirSync(join(root, name), { mode: 0o700 });
  writeFileSync(join(root, 'opencode.cjs'), fixture);
  writeFileSync(join(root, 'mode'), 'serve');
  writeFileSync(join(root, 'answer'), 'ok');
  return root;
}

function launch(mode, server, root) {
  const app = join(root, 'App');
  const child = spawn(process.execPath, [self, '--worker', mode, server, root], { stdio: ['ignore', 'pipe', 'inherit'], env: {
    PATH: process.env.PATH, HOME: join(root, 'home'), TMPDIR: root, XDG_STATE_HOME: join(root, 'home'), XDG_DATA_HOME: join(root, 'home'),
    OPENCHAMBER_UI_PASSWORD: secret, OPENCHAMBER_UI_PASSWORD_FILE: `/${secret}`, openchamber_ui_password: secret, OPENCHAMBER_PLUGIN_KEY_FILE: '/plugin',
    APPDIR: app, ARGV0: 'openchamber', LD_LIBRARY_PATH: `${app}/usr/lib:/own/lib`, OPENCODE_API_KEY: 'provider', GEMINI_API_KEY: 'gemini',
    OPENCHAMBER_OPENCODE_HEALTH_CONSECUTIVE_FAILURES: '3', OPENCHAMBER_OPENCODE_HEALTH_TIMEOUT_MS: mode === 'health' ? '250' : '5000',
    OPENCHAMBER_OPENCODE_HEALTH_CACHE_MS: '1', ...(mode === 'start' && { HTTPS_PROXY: 'http://127.0.0.1:9' }) } });
  return { child, first: once(createInterface({ input: child.stdout }), 'line').then(([line]) => line), exit: once(child, 'exit') };
}

async function run(mode, server) {
  const root = prepare();
  try {
    const { first, exit } = launch(mode, server, root);
    const line = await Promise.race([first, exit.then(([code, signal]) => { throw new Error(`${mode} ended early: ${code ?? signal}`); })]);
    await exit;
    return JSON.parse(normalize(line, root).replace(/<pid>/g, '0'));
  } finally {
    for (const pid of pidsOf(root)) if (alive(pid)) process.kill(pid, 'SIGKILL');
    rmSync(root, { recursive: true, force: true });
  }
}

async function handover(before, after) {
  const root = prepare();
  writeFileSync(join(root, 'mode'), 'polite');
  try {
    const owner = launch('own', before, root);
    const owned = JSON.parse(await owner.first);
    assert(owned.pid, `The first owner started nothing: ${owned.error}`);
    owner.child.kill('SIGKILL');
    await owner.exit;
    assert(alive(owned.pid), 'OpenCode has to survive its owner');
    const next = launch('adopt', after, root);
    const line = await Promise.race([next.first, next.exit.then(() => { throw new Error('The second owner ended early'); })]);
    const adopted = JSON.parse(line);
    assert.equal(adopted.pid, owned.pid, `OpenCode was replaced: ${line}`);
    assert.equal(adopted.port, owned.port);
    return JSON.parse(normalize(line, root).replace(/<pid>/g, '0'));
  } finally {
    for (const pid of pidsOf(root)) if (alive(pid)) process.kill(pid, 'SIGKILL');
    rmSync(root, { recursive: true, force: true });
  }
}

if (process.argv[2] === '--worker') await worker(...process.argv.slice(3));
else {
  const current = serverDirectory(resolve(process.argv[2]));
  const reference = process.argv[3] && serverDirectory(resolve(process.argv[3]));
  for (const mode of Object.keys(scenarios)) {
    const actual = await run(mode, current);
    if (mode === 'start') {
      assert.deepEqual(actual.result.leaked, [], 'The UI password reached OpenCode');
      assert(actual.result.log.some(([kind, clean]) => kind === 'import' && clean), 'The UI password reached the session import');
      assert.equal(actual.result.env.OPENCODE_API_KEY, 'provider');
    }
    if (reference) {
      const expected = await run(mode, reference);
      const shared = value => JSON.parse(JSON.stringify(value, (key, item) => key === 'leaked' ? undefined
        : Array.isArray(item) && item[0] === 'import' ? ['import'] : item));
      assert.deepEqual(shared(actual), shared(expected), mode);
    }
    console.log(`${mode}: ${reference ? 'same as the reference' : 'passed'}`);
  }
  if (process.platform === 'linux') {
    const pairs = [[current, current], ...(reference ? [[reference, reference], [reference, current], [current, reference]] : [])];
    const results = [];
    for (const [before, after] of pairs) results.push(await handover(before, after));
    for (const result of results) assert.deepEqual(result, results[0]);
    console.log(`adoption after a killed owner: ${pairs.length} pairs passed`);
  }
}

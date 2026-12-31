import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';

if (import.meta.main) {
  const code = realpathSync(process.argv[2]);
  const install = dirname(code);
  assert.ok(existsSync(`${install}/resources/app/product.json`), 'Pass the Electron executable, not the CLI wrapper');
  const extension = resolve(import.meta.dir, '../../vscode');
  const work = mkdtempSync('/tmp/opencode/code-test.');
  const env = {
    HOME: `${work}/home`, PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', TMPDIR: `${work}/tmp`,
    XDG_CONFIG_HOME: `${work}/config`, XDG_DATA_HOME: `${work}/data`, XDG_CACHE_HOME: `${work}/cache`,
    XDG_RUNTIME_DIR: `${work}/runtime`, XDG_STATE_HOME: `${work}/state`, GIT_CONFIG_NOSYSTEM: '1',
    OPENCHAMBER_DATA_DIR: `${work}/oc`, OPENCHAMBER_DISABLE_WEBVIEW_HMR: '1', CODE_CHECK: work,
  };
  const options = { cwd: work, env };
  try {
    for (const dir of ['home', 'profile/User', 'extensions', 'dev', 'runtime', 'tmp']) {
      mkdirSync(`${work}/${dir}`, { recursive: true, mode: 0o700 });
    }
    writeFileSync(`${work}/profile/User/settings.json`, JSON.stringify({
      'telemetry.telemetryLevel': 'off', 'update.mode': 'none', 'extensions.autoUpdate': false,
      'extensions.autoCheckUpdates': false, 'git.enabled': false, 'workbench.startupEditor': 'none',
    }));
    writeFileSync(`${work}/dev/package.json`, JSON.stringify({
      name: 'code-check', publisher: 'local', version: '0.0.1',
      engines: JSON.parse(readFileSync(`${extension}/package.json`, 'utf8')).engines,
      activationEvents: [], main: './scenario.cjs',
    }));
    const folders = ['first', 'second'].map(path => ({ path }));
    for (const { path } of folders) {
      execFileSync('git', ['init', '-q', path], options);
      writeFileSync(`${work}/${path}/same name.txt`, `${path}\n`);
    }
    writeFileSync(`${work}/code.code-workspace`, JSON.stringify({ folders }));
    execFileSync(`${extension}/node_modules/.bin/esbuild`, [import.meta.path, `--alias:extension=${extension}`,
      '--bundle', '--platform=node', '--format=cjs', '--define:import.meta.main=false',
      '--define:import.meta.dir=undefined', '--define:import.meta.path=undefined', '--supported:dynamic-import=false',
      '--define:import.meta.url=checkModuleUrl', '--banner:js=const checkModuleUrl = require("node:url").pathToFileURL(__filename).href;',
      '--main-fields=module,main', '--external:vscode', '--outfile=dev/scenario.cjs'],
    { ...options, env: { ...env, NODE_PATH: `${extension}/node_modules`, GOMAXPROCS: '2' } });
    execFileSync('timeout', ['-k', '5', '75', 'unshare', '-Urnm', 'bash', '-ec', `
      mount --bind "$1" "$1"
      mount -o remount,bind,ro "$1"
      ip link set lo up
      exec xvfb-run -a "$2" --no-sandbox --disable-gpu --disable-extensions \
        --skip-welcome --disable-updates --disable-workspace-trust \
        --user-data-dir="$PWD/profile" --extensions-dir="$PWD/extensions" \
        --extensionDevelopmentPath="$PWD/dev" --extensionTestsPath="$PWD/dev/scenario.cjs" \
        "$PWD/code.code-workspace"
    `, 'bash', install, code], { ...options, env: { ...env, PATH: '/usr/sbin:/usr/bin:/bin' }, stdio: 'ignore' });
    assert.equal(readFileSync(`${work}/step`, 'utf8'), 'complete');
    console.log('VS Code: proxy, cancellation, SSE reconnect and multi-root Git staging passed');
  } catch (error) {
    console.error('Last completed step:', existsSync(`${work}/step`) ? readFileSync(`${work}/step`, 'utf8') : 'startup');
    throw error;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}
const rewind = 'api.session-revert-conversation-only.v1';

export function activate(context) {
  return { check: () => check(context) };
}

export async function run() {
  const work = process.env.CODE_CHECK;
  assert.match(work, /^\/tmp\/opencode\/code-test\.\w+$/);
  assert.equal(homedir(), `${work}/home`);
  assert.equal(process.env.OPENCHAMBER_DATA_DIR, `${work}/oc`);
  for (const name of ['CONFIG', 'DATA', 'CACHE', 'STATE']) {
    assert.equal(process.env[`XDG_${name}_HOME`], `${work}/${name.toLowerCase()}`);
  }
  const vscode = await import('vscode');
  const extension = vscode.extensions.getExtension('local.code-check');
  await (await extension.activate()).check();
}

async function check(context) {
  const vscode = await import('vscode');
  const { ChatViewProvider } = await import('extension/src/ChatViewProvider');
  const { handleBridgeMessage } = await import('extension/src/bridge');
  const { localRuntimeInfoResponse } = await import('extension/webview/localRuntimeInfo');
  const work = process.env.CODE_CHECK;
  assert.match(work, /^\/tmp\/opencode\/code-test\.\w+$/);
  const completed = step => writeFileSync(`${work}/step`, step);
  completed('activation');
  const roots = vscode.workspace.workspaceFolders.map(folder => folder.uri.fsPath);
  assert.deepEqual(roots, [`${work}/first`, `${work}/second`]);
  const git = (cwd, ...args) => execFileSync('/usr/bin/git', args, { cwd, encoding: 'utf8' }).trim();
  const indexes = () => roots.map(root => git(root, 'ls-files', '--stage'));
  const before = indexes();
  assert.deepEqual(before, ['', '']);
  const firstIndex = `${roots[0]}/.git/index`;
  assert.equal(existsSync(firstIndex), false);
  completed('workspace setup');

  const requests = [];
  const pending = deferred();
  const cancelled = deferred();
  const closed = deferred();
  const chunks = [deferred(), deferred()];
  const streams = [];
  const server = createServer((req, res) => {
    requests.push(`${req.method} ${req.url}`);
    res.setHeader('content-type', 'application/json');
    switch (req.url) {
      case '/api/info':
        return res.end(JSON.stringify({ version: '2.6.7', pid: 1 }));
      case '/openapi.json':
        return res.end(JSON.stringify({ paths: { '/api/session/{sessionID}/revert/conversation-only': { post: {} } } }));
      case '/api/info?slow=1':
        res.on('close', () => cancelled.resolve());
        res.write('{');
        pending.resolve();
        return;
      case '/api/event?source=code':
        streams.push(res);
        if (streams.length === 2) res.on('close', () => closed.resolve());
        res.setHeader('content-type', 'text/event-stream');
        res.write(`data: ${streams.length}\n\n`);
        return;
      default:
        res.writeHead(404).end('{}');
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const target = `http://127.0.0.1:${server.address().port}`;
  const manager = {
    getApiUrl: () => target, getOpenCodeAuthHeaders: () => ({}),
    getStatus: () => 'connected', getDebugInfo: () => ({ mode: 'external' }),
  };
  let seq = 0;
  const call = (type, payload, id = String(++seq)) => handleBridgeMessage({ id, type, payload }, { manager, context });
  const proxy = (path, id) => call('api:proxy', { path, method: 'GET' }, id);
  const view = new ChatViewProvider(context, context.extensionUri, manager);
  const streamId = 'sse_webview_1_1';
  const events = [];
  let buffer = '';
  view._view = { webview: { postMessage(message) {
    if (message.type === 'api:sse:chunk') {
      assert.equal(message.streamId, streamId);
      buffer += message.chunk;
      const frames = buffer.split('\n\n');
      buffer = frames.pop();
      for (const frame of frames) {
        chunks[events.length]?.resolve();
        events.push(frame);
      }
    }
    return Promise.resolve(true);
  } } };
  try {
    const info = await proxy('/api/info');
    assert.equal(info.data.status, 200);
    assert.equal(JSON.parse(info.data.bodyText).version, '2.6.7');
    const refusal = await proxy('/api/event');
    assert.equal(refusal.data.status, 400);
    const slow = proxy('/api/info?slow=1', 'slow');
    await pending.promise;
    const abort = await call('api:proxy:abort', { requestID: 'slow' });
    assert.equal(abort.data.aborted, true);
    const interrupted = await slow;
    assert.equal(interrupted.data.status, 502);
    assert.match(JSON.parse(interrupted.data.bodyText).error, /abort/i);
    await cancelled.promise;
    completed('proxy abort');
    const version = await localRuntimeInfoResponse('/api/version', 'GET', undefined, async () => {
      const result = await call('api:opencode/capabilities');
      assert.equal(result.success, true);
      return result.data;
    });
    const advertised = await version.json();
    assert.equal(advertised.runtime, 'vscode');
    assert.deepEqual(advertised.compatibility, {
      apiVersion: 1, minClientApiVersion: 1, capabilities: [rewind], pendingCapabilities: [],
    });
    completed('capabilities');
    const start = await view._startSseProxy({
      id: 'open', type: 'api:sse:start', payload: { streamId, path: '/api/global/event?source=code' },
    });
    assert.equal(start.data.status, 200);
    assert.equal(start.data.streamId, streamId);
    await chunks[0].promise;
    completed('first SSE frame');
    streams[0].destroy();
    await chunks[1].promise;
    completed('SSE reconnect');
    const stop = await view._stopSseProxy({ id: 'stop', type: 'api:sse:stop', payload: { streamId } });
    assert.equal(stop.data.stopped, true);
    await closed.promise;
    assert.deepEqual(events, ['data: 1', 'data: 2']);
    completed('SSE abort');
    const directory = roots[1];
    const invalid = await call('api:git/stage', { directory });
    assert.equal(invalid.success, false);
    assert.deepEqual(indexes(), before);
    completed('invalid Git request');
    const stage = await call('api:git/stage', { directory, path: 'same name.txt' });
    assert.equal(stage.success, true, stage.error);
    assert.equal(stage.data.success, true);
    const after = indexes();
    assert.equal(after[0], '');
    assert.equal(existsSync(firstIndex), false);
    assert.equal(git(directory, 'show', ':same name.txt'), 'second');
    assert.equal(git(directory, 'ls-files'), 'same name.txt');
    completed('second index');
    assert.deepEqual(requests, ['GET /api/info', 'GET /api/info?slow=1', 'GET /api/info', 'GET /openapi.json',
      'GET /api/event?source=code', 'GET /api/event?source=code']);
    completed('complete');
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

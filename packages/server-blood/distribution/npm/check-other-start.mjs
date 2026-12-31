import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/${name}.js`)));
  const { readOpenCodeLoad, parseProcessTable, summarizeOpenCodeTree } = await load('diagnostics/opencode-load');
  const { recordStartupPerformance } = await load('diagnostics/startup-performance');
  const { runCliEntryIfMain } = await load('server-frame/cli-entry-runtime');
  const { createBrowserSessionAuth } = await load('server-frame/browser-session-auth');
  const { createFeatureFolderWatches } = await load('server-frame/feature-folder-watches');
  const directories = await load('upstreams/remote-directory');
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 60000)'], { stdio: 'ignore' });
  try {
    await once(child, 'spawn');
    const result = await readOpenCodeLoad({
      buildOpenCodeUrl: route => route, getOpenCodeAuthHeaders: () => ({}),
      fetchImpl: async route => route === '/api/info' ? Response.json({ pid: child.pid }) : new Response(null, { status: 503 }),
    });
    assert.equal(result.locations, null);
    assert.equal(result.processes.childProcesses, 0);
  } finally { child.kill(); await once(child, 'exit'); }
  const table = parseProcessTable('2 3 2048 OpenCode\n3 2 1536 test app\ninvalid\n4 3 1024 x');
  const tree = summarizeOpenCodeTree(table, 2);
  assert.deepEqual(tree, { openCodeMb: 2, childProcesses: 2, childMb: 3 });
  const events = [];
  const info = console.info;
  process.env.OPENCHAMBER_STARTUP_PERF = 'TRUE';
  try {
    console.info = (label, { at, ...details }) => events.push([label, details]);
    recordStartupPerformance('unknown');
    recordStartupPerformance('opencode.bootstrap.ready', { durationMs: 1.2, attempt: 1.5, routeClass: 'secret', outcome: 'ready' });
  } finally { console.info = info; }
  const env = { OPENCHAMBER_UI_PASSWORD_FILE: 'file' };
  const deps = {
    process: { argv: ['node', 'main', 'serve'], env },
    parseServeCliOptions(input) { assert.equal(input.env, env); events.push(input.argv); return { port: 123 }; },
    setExitOnShutdown(value) { events.push(value); }, async startServer(options) { events.push(options); },
  };
  runCliEntryIfMain({ ...deps, currentFilename: 'other' });
  runCliEntryIfMain({ ...deps, currentFilename: 'main' });
  for (const scope of ['local', 'tunnel', 'unknown-public']) {
    const auth = createBrowserSessionAuth({
      tunnelAuthController: {
        classifyRequestScope: () => scope,
        requireTunnelSession(req, res, next) { events.push(scope); if (scope === 'tunnel') next(); },
      },
      uiAuthController: { requireSessionAuth: async (req, res, next) => next() },
    });
    await auth({}, {}, async () => events.push(`allowed:${scope}`));
  }
  assert.ok(!events.includes('allowed:unknown-public'));
  const watchers = createFeatureFolderWatches();
  const change = { source: 'settings' };
  const runtime = {
    subscribeSettingsChanges(fn) { fn(change); return () => events.push('off'); },
    watchSettingsFiles({ onChange }) { return { ready: onChange(change), stop: () => events.push('stop') }; },
    async reconcileExternalSettings(value) { assert.equal(value, change); events.push('ready'); },
  };
  for (let i = 0; i < 2; i++) await watchers.start({ settingsRuntime: runtime }, (type, value) => {
    assert.equal(value, change); events.push(type);
  });
  watchers.stop();
  watchers.stop();
  const paths = [' /spaces\\abcdef123456/./sub/', '/spacesX', '/', '/spaces/ABC'].map(input => {
    const directory = directories.normalizeRemoteDirectory(input);
    return [directory, directories.isSpaceDirectory(input), directories.spaceIdOfSpaceDirectory(input), directories.remoteDirectoryKind(directory)];
  });
  return { events, tree, paths };
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Real ps, cyclic process table, CLI entry, browser session routing, watcher replacement and remote paths match');

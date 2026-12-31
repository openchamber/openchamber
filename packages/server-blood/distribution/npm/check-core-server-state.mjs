import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(path.resolve(process.argv[2], `build/server/lib/opencode/${name}.js`)));
const { createHmrStateRuntime } = await load('hmr-state-runtime');
const { createOpenCodeAuthStateRuntime } = await load('auth-state-runtime');
const notices = await load('launch-notices');
const { createReadinessHold } = await load('readiness-hold');
const { createOpenCodeResolutionRuntime } = await load('opencode-resolution-runtime');
const env = { OPENCODE_PASSWORD: '  fixture  ', OPENCHAMBER_OPENCODE_CWD: '  /custom  ' };
const globals = {};
const hmr = createHmrStateRuntime({ globalThisLike: globals, processLike: { env }, os: { homedir: () => '/home' }, stateKey: 'key' });
const stored = hmr.getOrCreateHmrState();
assert.equal(stored, globals.key);
assert.equal(stored.openCodeWorkingDirectory, '/custom');
hmr.ensureUserProvidedOpenCodePassword(stored);
delete env.OPENCODE_PASSWORD;
hmr.ensureUserProvidedOpenCodePassword(stored);
assert.equal(hmr.getUserProvidedOpenCodePassword(stored), 'fixture');
const runtime = hmr.restoreRuntimeFromState({ hmrState: stored, userProvidedOpenCodePassword: 'fixture' });
assert.equal(runtime.openCodeBaseUrl, null);
assert.equal(runtime.openCodeAuthSource, 'user-env');
const child = {};
runtime.openCodeProcess = child;
let writes = 0;
const auth = createOpenCodeAuthStateRuntime({
  crypto, process: { env }, getAuthPassword: () => runtime.openCodeAuthPassword,
  getAuthSource: () => runtime.openCodeAuthSource, getUserProvidedPassword: () => stored.userProvidedOpenCodePassword,
  setAuthPassword: value => { runtime.openCodeAuthPassword = value; },
  setAuthSource: value => { runtime.openCodeAuthSource = value; },
  syncToHmrState() { writes++; hmr.syncStateFromRuntime(stored, runtime); },
});
assert.equal(await auth.ensureLocalOpenCodeServerPassword({ rotateManaged: true }), 'fixture');
assert.equal(stored.openCodeProcess, child);
assert.equal(stored.openCodeAuthSource, 'user-env');
stored.userProvidedOpenCodePassword = null;
auth.setOpenCodeAuthState('  padded  ', 'shared-service');
assert.equal(auth.getOpenCodeAuthHeaders().Authorization, `Basic ${Buffer.from('opencode:  padded  ').toString('base64')}`);
assert.equal(await auth.ensureLocalOpenCodeServerPassword(), '  padded  ');
const rotated = await auth.ensureLocalOpenCodeServerPassword({ rotateManaged: true });
assert.equal(rotated.length, 43);
assert.equal(env.OPENCODE_SERVER_PASSWORD === rotated, true);
auth.setOpenCodeAuthState(' ', 'generated');
assert.equal(auth.isOpenCodeConnectionSecure(), false);
assert.equal(Object.hasOwn(env, 'OPENCODE_SERVER_PASSWORD'), false);
assert.equal(writes, 5);
const stale = Promise.withResolvers();
assert.deepEqual(await notices.checkOpenCodeFileWatching({}, 'bundled-server', () => stale.promise), {});
const shortage = { missing: 'files' };
assert.deepEqual(await notices.checkOpenCodeFileWatching({}, null, async () => shortage), { OPENCODE_FILEWATCHER_DISABLE: '1' });
stale.resolve({ missing: 'instances', limit: 1 });
await stale.promise;
assert.equal(notices.openCodeLaunchNotices(false).openCodeWatchShortage, shortage);
assert.equal(notices.openCodeLaunchNotices(true).openCodeWatchShortage, null);
await notices.checkOpenCodeFileWatching({ OPENCODE_EXPERIMENTAL_DISABLE_FILEWATCHER: 'True' }, null, () => assert.fail());
assert.equal(notices.openCodeLaunchNotices(false).openCodeWatchShortage, null);
const state = { resolvedOpencodeBinarySource: 'settings', resolvedOpencodeBinary: '/custom/cli' };
const args = ['serve'];
const resolution = createOpenCodeResolutionRuntime({
  path, getResolvedState: () => state,
  resolveOpencodeCliPath() { state.resolvedOpencodeBinarySource = 'env'; return '/custom/cli'; },
  setResolvedOpencodeBinarySource(value) { state.resolvedOpencodeBinarySource = value; },
  async applyOpencodeBinaryFromSettings() { assert.equal(state.resolvedOpencodeBinarySource, 'settings'); },
  ensureOpencodeCliEnv() { state.resolvedNodeBinary = '/node'; },
  resolveManagedOpenCodeLaunchSpec: binary => ({ binary, args }),
});
const snapshot = await resolution.getOpenCodeResolutionSnapshot({ opencodeBinary: '/custom/cli' });
assert.equal(snapshot.launchArgs, args);
assert.equal(snapshot.detectedSourceNow, 'settings');
assert.equal(snapshot.node, '/node');
let calls = 0;
const ready = { openCodePort: 1, isOpenCodeReady: true, openCodeNotReadySince: 0, isRestartingOpenCode: false };
const starting = { ...ready, isOpenCodeReady: false };
const answers = [];
for (const [state, grace] of [[{ openCodePort: 1, isOpenCodeReady: true }], [{ openCodePort: 1 }], [ready, 30], [starting, 30], [{ ...starting, openCodeNotReadySince: null }, 30],
  [{ ...starting, openCodeNotReadySince: '0' }, 30], [{ ...starting, openCodeNotReadySince: 5 }, 30], [{ ...starting, openCodeNotReadySince: Date.now() }], [{ ...starting, openCodeNotReadySince: Date.now() }, null],
  [{ ...ready, openCodePort: null }, 30], [{ ...ready, isRestartingOpenCode: 1 }, 30], [{ ...ready, isOpenCodeReady: 1 }, 30]]) {
  let answer;
  const output = { setHeader() {}, json() {}, status(code) { answer = code; return this; } };
  await createReadinessHold({ getRuntime: () => state, readyGraceMs: grace })({ path: '/x', method: 'GET', originalUrl: '/api/x' }, output, () => { answer = 'next'; });
  answers.push(answer);
}
assert.deepEqual(answers, ['next', 'next', 'next', 503, 'next', 'next', 'next', 'next', 'next', 503, 503, 'next']);
const hold = createReadinessHold({ getRuntime: () => ({ openCodePort: null, isRestartingOpenCode: true }), readyGraceMs: 0 });
await hold({ path: '/health' }, {}, () => calls++);
assert.equal(calls, 1);
const response = { status(code) { this.code = code; return this; }, setHeader(key, value) { this[key] = value; }, json(value) { this.body = value; } };
await hold({ path: '/session/1/prompt', method: 'POST', originalUrl: '/api/session/1/prompt' }, response, () => assert.fail());
assert.equal(response.code, 503);
assert.equal(response['x-openchamber-error'], 'opencode-unreachable');
console.log('HMR identity, password precedence, stale watcher probe, launch source, and held prompt passed');

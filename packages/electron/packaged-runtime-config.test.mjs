import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { RUNTIME_CONFIG_SCRIPT, RUNTIME_CONFIG_SCRIPT_PATHNAME, createRuntimeConfigGate, injectRuntimeConfig, isRuntimeConfigFrame, readPackagedWindowRuntimeConfig, windowCredentials } from './packaged-runtime-config.mjs';

const HTML = '<html><head><script type="module" src="/assets/main.js"></script></head><body><div id="initial-loading"></div><script>late()</script></body></html>';

describe('packaged runtime config injection', () => {
  it('asks for the values before every other head script', () => {
    const html = injectRuntimeConfig(HTML, { pending: false });
    assert.ok(html.startsWith(`<html><head><script>${RUNTIME_CONFIG_SCRIPT}</script><script type="module"`));
    assert.ok(!html.includes(RUNTIME_CONFIG_SCRIPT_PATHNAME));
  });

  it('ends a pending document with the blocking script, after its loading screen and own scripts', () => {
    const html = injectRuntimeConfig(HTML, { pending: true });
    const tag = `<script src="${RUNTIME_CONFIG_SCRIPT_PATHNAME}"></script>`;
    assert.ok(html.endsWith(`<script>late()</script>${tag}</body></html>`));
    assert.ok(html.indexOf('initial-loading') < html.indexOf(tag));
    // A classic script without async/defer, so parsing (and therefore module execution) waits for it.
    assert.ok(!/async|defer|type=/.test(tag));
  });

  it('appends the blocking script to a document without a body end tag', () => {
    const html = injectRuntimeConfig('<p>x</p>', { pending: true });
    assert.equal(html, `<p>x</p><script src="${RUNTIME_CONFIG_SCRIPT_PATHNAME}"></script>`);
  });
});

describe('runtime config script', () => {
  const VALUES = {
    localOrigin: 'http://127.0.0.1:1',
    apiBaseUrl: 'http://127.0.0.1:2',
    clientToken: 'value',
    requestHeaders: { 'X-Hosting-Token': 'header-value' },
  };
  const run = (globals) => {
    const window = { ...globals };
    vm.runInNewContext(RUNTIME_CONFIG_SCRIPT, { window });
    return window;
  };

  it('keeps a tokenless window isolated from the main runtime', () => {
    for (const clientToken of [null, '', undefined]) {
      const config = { apiBaseUrl: 'https://other.example', clientToken };
      const window = run({ __OPENCHAMBER_READ_RUNTIME_CONFIG__: () => ({ ...config, ...windowCredentials(config, VALUES) }) });
      assert.equal(window.__OPENCHAMBER_CLIENT_TOKEN__, undefined);
      assert.equal(window.__OPENCHAMBER_RUNTIME_HEADERS__, undefined);
    }
    assert.equal(windowCredentials({ clientToken: null }, VALUES).clientToken, '');
    assert.equal(windowCredentials({ clientToken: '' }, VALUES).clientToken, '');
    assert.equal(windowCredentials({ clientToken: undefined }, VALUES).clientToken, VALUES.clientToken);
    assert.equal(windowCredentials({}, VALUES).clientToken, VALUES.clientToken);
    assert.equal(windowCredentials({ apiBaseUrl: 'https://other.example', clientToken: 'other' }, VALUES).clientToken, 'other');
  });

  it('sets what the bridge returns', () => {
    const window = run({ __OPENCHAMBER_READ_RUNTIME_CONFIG__: () => VALUES });
    assert.equal(window.__OPENCHAMBER_LOCAL_ORIGIN__, VALUES.localOrigin);
    assert.equal(window.__OPENCHAMBER_API_BASE_URL__, VALUES.apiBaseUrl);
    assert.equal(window.__OPENCHAMBER_CLIENT_TOKEN__, VALUES.clientToken);
    assert.deepEqual(window.__OPENCHAMBER_RUNTIME_HEADERS__, VALUES.requestHeaders);
  });

  it('keeps the values the preload exposed for this window', () => {
    const window = run({
      __OPENCHAMBER_READ_RUNTIME_CONFIG__: () => VALUES,
      __OPENCHAMBER_API_BASE_URL__: 'http://other-host',
      __OPENCHAMBER_CLIENT_TOKEN__: 'other-value',
      __OPENCHAMBER_RUNTIME_HEADERS__: { 'X-Other': 'other-value' },
    });
    assert.equal(window.__OPENCHAMBER_API_BASE_URL__, 'http://other-host');
    assert.equal(window.__OPENCHAMBER_CLIENT_TOKEN__, 'other-value');
    assert.deepEqual(window.__OPENCHAMBER_RUNTIME_HEADERS__, { 'X-Other': 'other-value' });
  });

  it('sets the boot outcome before the application runs, so it never waits for the one injected at dom-ready', () => {
    const outcome = { target: 'local', status: 'ok', localAvailable: true };
    assert.deepEqual(run({ __OPENCHAMBER_READ_RUNTIME_CONFIG__: () => ({ ...VALUES, bootOutcome: outcome }) }).__OPENCHAMBER_DESKTOP_BOOT_OUTCOME__, outcome);
    assert.equal(run({ __OPENCHAMBER_READ_RUNTIME_CONFIG__: () => ({ ...VALUES, bootOutcome: null }) }).__OPENCHAMBER_DESKTOP_BOOT_OUTCOME__, undefined);
  });

  it('tells the page whether its local server had started when the page loaded', () => {
    assert.equal(run({ __OPENCHAMBER_READ_RUNTIME_CONFIG__: () => ({ ...VALUES, localServerStarted: true }) }).__OPENCHAMBER_LOCAL_SERVER_STARTED__, true);
    assert.equal(run({ __OPENCHAMBER_READ_RUNTIME_CONFIG__: () => VALUES }).__OPENCHAMBER_LOCAL_SERVER_STARTED__, false);
  });

  it('leaves the token and headers unset when there are none', () => {
    const window = run({ __OPENCHAMBER_READ_RUNTIME_CONFIG__: () => ({ ...VALUES, clientToken: '', requestHeaders: {} }) });
    assert.equal(window.__OPENCHAMBER_CLIENT_TOKEN__, undefined);
    assert.equal(window.__OPENCHAMBER_RUNTIME_HEADERS__, undefined);
  });

  it('sets nothing in a frame without the bridge, or when main refuses', () => {
    assert.deepEqual(run({}), {});
    assert.equal(run({ __OPENCHAMBER_READ_RUNTIME_CONFIG__: () => null }).__OPENCHAMBER_API_BASE_URL__, undefined);
  });
});

describe('runtime config frame check', () => {
  it('accepts only the top frame of the packaged application', () => {
    assert.equal(isRuntimeConfigFrame({ parent: null, origin: 'openchamber-ui://app' }), true);
    assert.equal(isRuntimeConfigFrame({ parent: {}, origin: 'openchamber-ui://app' }), false);
    assert.equal(isRuntimeConfigFrame({ parent: {}, origin: 'null' }), false);
    assert.equal(isRuntimeConfigFrame({ parent: null, origin: 'http://127.0.0.1:3000' }), false);
    assert.equal(isRuntimeConfigFrame({ parent: null, origin: 'null' }), false);
    assert.equal(isRuntimeConfigFrame(null), false);
  });

  it('refuses a frame that is already gone', () => {
    const gone = { get parent() { throw new Error('Render frame was disposed'); } };
    assert.equal(isRuntimeConfigFrame(gone), false);
  });

  it('allows a trusted server-served top frame to read the updated Local snapshot while refusing third-party origins', () => {
    const state = {
      localUiUrl: 'http://127.0.0.1:3000/index.html',
      localOrigin: 'http://127.0.0.1:3000',
      sidecarUrl: 'http://127.0.0.1:3000',
      apiBaseUrl: 'http://127.0.0.1:3000',
      startupResolved: true,
    };
    const localSwitched = {
      apiBaseUrl: 'http://127.0.0.1:3000',
      clientToken: 'local-token',
      requestHeaders: {},
      relayHostId: '',
      runtimeKey: 'local',
      explicitRuntime: true,
    };
    const serverServed = readPackagedWindowRuntimeConfig(
      { parent: null, origin: 'http://127.0.0.1:3000' },
      null,
      state,
      () => false,
      localSwitched,
    );
    assert.equal(serverServed?.apiBaseUrl, 'http://127.0.0.1:3000');
    assert.equal(serverServed?.relayHostId, '');
    assert.equal(serverServed?.explicitRuntime, true);
    assert.equal(serverServed?.runtimeKey, 'local');

    assert.equal(
      readPackagedWindowRuntimeConfig({ parent: null, origin: 'https://evil.example' }, null, state, () => false, localSwitched),
      null,
    );
    assert.equal(
      readPackagedWindowRuntimeConfig({ parent: {}, origin: 'http://127.0.0.1:3000' }, null, state, () => false, localSwitched),
      null,
    );
  });
});

describe('runtime config of a dev window behind the Vite proxy', () => {
  const state = {
    localUiUrl: 'http://127.0.0.1:5173', localOrigin: 'http://127.0.0.1:3901', sidecarUrl: 'http://127.0.0.1:3901',
    apiBaseUrl: 'https://default.example', clientToken: 'default-token', startupResolved: true,
  };
  const read = (origin, windowConfig) => {
    const { apiBaseUrl, clientToken } = readPackagedWindowRuntimeConfig({ parent: null, origin }, null, state, () => false, windowConfig);
    return { apiBaseUrl, clientToken };
  };
  const local = { apiBaseUrl: 'http://127.0.0.1:3901/', clientToken: 'local-token' };
  const remote = { apiBaseUrl: 'https://remote.example', clientToken: 'remote-token' };

  it('leaves Local without an address and keeps a remote endpoint', () => {
    assert.deepEqual(read(state.localUiUrl, { apiBaseUrl: '', clientToken: '' }), { apiBaseUrl: '', clientToken: '' });
    assert.deepEqual(read(state.localUiUrl, local), { apiBaseUrl: '', clientToken: '' });
    assert.deepEqual(read(state.localUiUrl, remote), remote);
  });

  it('keeps every endpoint of packaged and server-served windows', () => {
    for (const origin of ['openchamber-ui://app', state.localOrigin]) {
      assert.deepEqual(read(origin, local), local);
      assert.deepEqual(read(origin, remote), remote);
    }
  });
});

describe('runtime config of a paired host', () => {
  it('never pairs its credentials with the local sidecar or startup server before relay restore', () => {
    const frame = { parent: null, origin: 'openchamber-ui://app' };
    const paired = {
      apiBaseUrl: '',
      clientToken: 'paired-token',
      requestHeaders: { 'X-Paired': 'paired-secret' },
      relayHostId: 'paired',
      runtimeKey: 'host:paired',
      explicitRuntime: true,
    };
    const read = (sidecarUrl) => readPackagedWindowRuntimeConfig(
      frame, null, { apiBaseUrl: 'https://remote.example', sidecarUrl, startupResolved: true }, () => false, paired,
    );
    const withSidecar = read('http://127.0.0.1:3000');
    assert.equal(withSidecar.apiBaseUrl, '');
    assert.equal(withSidecar.clientToken, '');
    assert.deepEqual(withSidecar.requestHeaders, {});
    assert.equal(withSidecar.relayHostId, 'paired');
    const withoutSidecar = read('');
    assert.equal(withoutSidecar.apiBaseUrl, '');
    assert.equal(withoutSidecar.clientToken, '');
    assert.deepEqual(withoutSidecar.requestHeaders, {});
    assert.equal(withoutSidecar.relayHostId, 'paired');
  });
});

describe('runtime config gate', () => {
  it('is open until held', async () => {
    const gate = createRuntimeConfigGate();
    assert.equal(gate.isHeld(), false);
    await gate.whenReleased();
  });

  it('holds waiters until released, then opens for later requests', async () => {
    const gate = createRuntimeConfigGate();
    gate.hold();
    gate.hold();
    assert.equal(gate.isHeld(), true);
    let released = false;
    const waiter = gate.whenReleased().then(() => { released = true; });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(released, false);
    gate.release();
    await waiter;
    assert.equal(released, true);
    assert.equal(gate.isHeld(), false);
    await gate.whenReleased();
  });

  it('tolerates a release without a hold', () => {
    const gate = createRuntimeConfigGate();
    gate.release();
    assert.equal(gate.isHeld(), false);
  });
});

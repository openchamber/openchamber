import assert from 'node:assert/strict';
import { test } from 'bun:test';

import { createRemoteHostsPolicy } from './remote-hosts-policy.mjs';

const LOCAL = 'http://127.0.0.1:3000';
const REMOTE = 'https://box.example.test';
const SSH_FORWARD = 'http://127.0.0.1:47001';

const fakeWindow = ({ runtimeKey = 'local', runtimeConfig = { apiBaseUrl: LOCAL }, url = 'openchamber-ui://app/index.html' } = {}) => ({
  __ocRuntimeKey: runtimeKey,
  __ocRuntimeConfig: runtimeConfig,
  closed: false,
  close() { this.closed = true; },
  destroy() { this.closed = true; },
  isDestroyed: () => false,
  webContents: { getURL: () => url },
});

const setup = ({ blocked = true, windows = [], answer = 0, localServer = true } = {}) => {
  const policy = { blocked, onChange: null };
  const calls = { mainToLocal: 0, sshStopped: 0, drained: 0, opened: [], dialogs: [], localWindows: 0, exited: 0 };
  const main = fakeWindow();
  const remoteHosts = createRemoteHostsPolicy({
    localHostId: 'local',
    hasLocalServer: () => localServer,
    exitApp: () => { calls.exited += 1; },
    isLocalUrl: (url) => String(url).startsWith(LOCAL),
    isPackagedUiUrl: (url) => url.startsWith('openchamber-ui://app/'),
    localUiUrl: () => 'openchamber-ui://app/index.html',
    localRuntimeConfig: () => ({ apiBaseUrl: LOCAL, clientToken: 'local-token', requestHeaders: {}, relayHostId: '' }),
    mainWindow: () => main,
    allWindows: () => [main, ...windows],
    switchMainWindowToLocal: async () => { calls.mainToLocal += 1; },
    openLocalWindow: async () => { calls.localWindows += 1; },
    stopSshTunnels: async () => { calls.sshStopped += 1; },
    drainHostActions: () => { calls.drained += 1; },
    readStoredDefaultHostId: () => 'ssh-box',
    isConfiguredHostUrl: (url) => url.startsWith(REMOTE),
    openExternal: async (url) => { calls.opened.push(url); },
    connectPrompt: (pairing) => ({ title: 'Connect?', message: `Connect to ${pairing.label}?`, detail: `Headers: ${pairing.headerNames.join(', ')}`, buttons: ['Connect', 'Cancel'] }),
    BrowserWindow: { getAllWindows: () => [] },
    showWindow: () => {},
    dialog: { showMessageBox: async (options) => { calls.dialogs.push(options); return { response: answer }; } },
    log: { info: () => {}, warn: () => {} },
    isPolicyBlocking: () => policy.blocked,
    watchPolicy: ({ onChange }) => { policy.onChange = onChange; },
  });
  return { policy, calls, main, remoteHosts };
};

test('with other machines off, saved hosts open nowhere and the saved default is read as this computer', async () => {
  const { remoteHosts, calls } = setup();
  assert.deepEqual(remoteHosts.effectiveHostsConfig({ hosts: [{ id: 'ssh-box' }], defaultHostId: 'ssh-box' }), { hosts: [{ id: 'ssh-box' }], defaultHostId: 'local' });
  assert.equal(remoteHosts.refusesHost('ssh-box'), true);
  assert.equal(remoteHosts.refusesHost('local'), false);
  for (const command of ['desktop_new_window_for_host', 'desktop_remote_password_login', 'desktop_host_update_server', 'desktop_ssh_connect']) {
    assert.equal(remoteHosts.intercepts(null, command, {}), true, command);
    await assert.rejects(remoteHosts.answer(command, {}), /organization's policy/);
  }
  assert.equal(remoteHosts.intercepts(null, 'desktop_open_host_session', { runtimeKey: 'host:ssh-box' }), true);
  assert.equal(remoteHosts.intercepts(null, 'desktop_open_host_session', { runtimeKey: 'local' }), false);
  assert.equal(remoteHosts.intercepts(null, 'desktop_new_window_at_url', { url: REMOTE }), true);
  assert.equal(remoteHosts.intercepts(null, 'desktop_new_window_at_url', { url: LOCAL }), false);
  assert.deepEqual(await remoteHosts.answer('desktop_host_probe', {}), { status: 'unreachable', latencyMs: 0 });
  assert.deepEqual(await remoteHosts.answer('desktop_take_pending_host_actions', {}), []);
  assert.equal(calls.drained, 1);
  assert.equal(remoteHosts.intercepts(null, 'desktop_open_external_url', { url: `${REMOTE}/session/1` }), true);
  await remoteHosts.answer('desktop_open_external_url', { url: `${REMOTE}/session/1` });
  assert.deepEqual(calls.opened, [`${REMOTE}/session/1`]);
});

test('with other machines off, a window asked for a saved host opens on this computer, an SSH forward included', () => {
  const { remoteHosts } = setup();
  const local = remoteHosts.localWindowOptions({ url: `${SSH_FORWARD}/`, runtimeConfig: { apiBaseUrl: SSH_FORWARD, clientToken: 'remote', runtimeKey: 'host:ssh-box' } });
  assert.equal(local.url, 'openchamber-ui://app/index.html');
  assert.deepEqual(local.runtimeConfig, { apiBaseUrl: LOCAL, clientToken: 'local-token', requestHeaders: {}, relayHostId: '', runtimeKey: 'local', explicitRuntime: true });
  assert.equal(remoteHosts.localWindowOptions({ runtimeConfig: { apiBaseUrl: REMOTE, clientToken: 'remote' } }).runtimeConfig.apiBaseUrl, LOCAL);
  const relay = remoteHosts.localWindowOptions({ url: 'openchamber-ui://app/index.html', runtimeConfig: { apiBaseUrl: '', relayHostId: 'relay-box' } });
  assert.equal(relay.runtimeConfig.relayHostId, '');
  const [url, , bootOutcome, runtimeConfig] = remoteHosts.localMainWindowArgs(`${REMOTE}/`, LOCAL, { target: 'remote', hostId: 'box' }, { apiBaseUrl: REMOTE });
  assert.equal(url, 'openchamber-ui://app/index.html');
  assert.equal(bootOutcome.target, 'local');
  assert.equal(runtimeConfig.apiBaseUrl, LOCAL);
});

test('with other machines off, the saved default host survives an edit and SSH does not connect', async () => {
  const { remoteHosts } = setup();
  const args = { input: { hosts: [], defaultHostId: 'local' } };
  assert.equal(remoteHosts.intercepts(null, 'desktop_hosts_set', args), false);
  assert.equal(args.input.defaultHostId, 'ssh-box');
  const withoutDefault = { input: { hosts: [] } };
  remoteHosts.intercepts(null, 'desktop_hosts_set', withoutDefault);
  assert.equal(withoutDefault.input.defaultHostId, 'ssh-box');
  const manager = remoteHosts.guardSshManager({ connect: async () => 'connected' });
  await assert.rejects(manager.connect('ssh-box'), /organization's policy/);
});

test('a pairing deep link is turned away with the policy instead of the trust question', async () => {
  const { remoteHosts, calls } = setup();
  assert.equal(await remoteHosts.confirmConnect({ label: 'Box', target: REMOTE, headerNames: ['CF-Access-Client-Secret'] }), false);
  assert.equal(calls.dialogs.length, 1);
  assert.match(calls.dialogs[0].message, /remoteMachines/);
});

test('with other machines allowed a connect link asks the trust question, its headers listed, and Cancel declines', async () => {
  const allowed = setup({ blocked: false });
  assert.equal(await allowed.remoteHosts.confirmConnect({ label: 'Box', target: REMOTE, headerNames: ['CF-Access-Client-Secret'] }), true);
  assert.equal(allowed.calls.dialogs[0].type, 'warning');
  assert.match(allowed.calls.dialogs[0].detail, /CF-Access-Client-Secret/);
  assert.equal(allowed.calls.dialogs[0].cancelId, 1);
  const declined = setup({ blocked: false, answer: 1 });
  assert.equal(await declined.remoteHosts.confirmConnect({ label: 'Box', target: REMOTE, headerNames: [] }), false);
});

test('when the policy turns other machines off, windows on another machine return to this computer and SSH stops', async () => {
  const hostWindow = fakeWindow({ runtimeKey: 'host:box', runtimeConfig: { apiBaseUrl: REMOTE, clientToken: 'remote' }, url: `${REMOTE}/` });
  const inPage = fakeWindow({ runtimeKey: 'relay:srv@wss://relay', runtimeConfig: { apiBaseUrl: LOCAL } });
  const miniChat = fakeWindow({ runtimeKey: 'host:box', runtimeConfig: { apiBaseUrl: REMOTE }, url: 'openchamber-ui://app/mini-chat.html?mode=draft' });
  const localWindow = fakeWindow();
  const { policy, calls, main, remoteHosts } = setup({ blocked: false, windows: [hostWindow, inPage, miniChat, localWindow] });
  main.__ocRuntimeKey = 'host:box';
  assert.equal(remoteHosts.intercepts(null, 'desktop_ssh_connect', {}), false);
  policy.blocked = true;
  policy.onChange();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.sshStopped, 1);
  assert.equal(calls.mainToLocal, 1);
  assert.equal(hostWindow.closed, true);
  assert.equal(inPage.closed, true);
  assert.equal(miniChat.closed, true);
  assert.equal(calls.localWindows, 2);
  assert.equal(localWindow.closed, false);
});

test('when the policy turns other machines off, an existing proxy browser window closes', () => {
  const proxyWindow = fakeWindow();
  proxyWindow.__ocProxyHostId = 'box';
  const { policy } = setup({ blocked: false, windows: [proxyWindow] });
  policy.blocked = true;
  policy.onChange();
  assert.equal(proxyWindow.closed, true);
});

test('a window that switches to another machine in the page goes back to this computer', async () => {
  const window = fakeWindow({ url: 'openchamber-ui://app/index.html' });
  const { remoteHosts, calls, main } = setup({ windows: [window] });
  assert.equal(remoteHosts.intercepts(window, 'desktop_set_window_runtime_key', { runtimeKey: 'host:box' }), false);
  await Promise.resolve();
  assert.equal(window.closed, true);
  assert.equal(calls.localWindows, 1);
  for (const runtimeKey of ['local', `${LOCAL}`, `url:${LOCAL}`, 'url:openchamber-ui://app', 'host:local', 'host:__env', '']) {
    assert.equal(remoteHosts.intercepts(main, 'desktop_set_window_runtime_key', { runtimeKey }), false);
  }
  await Promise.resolve();
  assert.equal(calls.mainToLocal, 0, 'this computer reported by its own address is no reason to reset');
  remoteHosts.intercepts(main, 'desktop_set_window_runtime_key', { runtimeKey: `url:${SSH_FORWARD}` });
  await Promise.resolve();
  assert.equal(calls.mainToLocal, 1, 'an SSH forward on another loopback port is another machine');
  remoteHosts.intercepts(main, 'desktop_set_window_runtime_key', { runtimeKey: 'host:box' });
  await Promise.resolve();
  assert.equal(calls.mainToLocal, 2);
});

test('with other machines allowed nothing is refused or rewritten', () => {
  const { remoteHosts } = setup({ blocked: false });
  assert.equal(remoteHosts.intercepts(null, 'desktop_ssh_connect', {}), false);
  assert.equal(remoteHosts.refusesHost('ssh-box'), false);
  const options = { url: `${REMOTE}/`, runtimeConfig: { apiBaseUrl: REMOTE } };
  assert.equal(remoteHosts.localWindowOptions(options), options);
  assert.deepEqual(remoteHosts.effectiveHostsConfig({ hosts: [], defaultHostId: 'box' }).defaultHostId, 'box');
});

test('OPENCHAMBER_SERVER_URL to another machine opens this computer instead and says why once, while this computer itself stays allowed', async () => {
  const { remoteHosts, calls } = setup();
  assert.equal(await remoteHosts.serverUrlOverride(REMOTE), '');
  assert.equal(await remoteHosts.serverUrlOverride(REMOTE), '');
  assert.equal(calls.dialogs.length, 1);
  assert.match(calls.dialogs[0].message, /remoteMachines/);
  assert.equal(await remoteHosts.serverUrlOverride(`${LOCAL}/`), `${LOCAL}/`);
  assert.equal(await remoteHosts.serverUrlOverride(''), '');
  assert.equal(calls.exited, 0);
  assert.equal(await setup({ blocked: false }).remoteHosts.serverUrlOverride(REMOTE), REMOTE);
});

test('without a local server to fall back to, OPENCHAMBER_SERVER_URL to another machine shows the policy and quits instead of connecting', async () => {
  const { remoteHosts, calls } = setup({ localServer: false });
  let settled = false;
  void remoteHosts.serverUrlOverride(REMOTE).then(() => { settled = true; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.dialogs.length, 1);
  assert.equal(calls.exited, 1);
  assert.equal(settled, false);
});

test('the policy exposes proxy-browser eligibility for the saved host dispatch', () => {
  const { remoteHosts } = setup({ blocked: false });
  assert.equal(remoteHosts.isProxyBrowserEligible({ proxyBrowser: true, url: REMOTE }), true);
  assert.equal(remoteHosts.isProxyBrowserEligible({ proxyBrowser: true, url: 'http://box.example.test' }), false);
  assert.equal(remoteHosts.isProxyBrowserEligible({ proxyBrowser: true, url: REMOTE, relay: {} }), false);
  assert.equal(remoteHosts.isProxyBrowserEligible({ proxyBrowser: true, url: REMOTE, sshForwarded: true }), false);
  assert.equal(remoteHosts.isProxyBrowserEligible({ url: REMOTE }), false);
});

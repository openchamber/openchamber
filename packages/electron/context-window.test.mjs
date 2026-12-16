import assert from 'node:assert/strict';
import test from 'node:test';
import { buildContextWindowUrl, inheritContextWindowRuntime, isContextWindowOwnerId, readContextWindowState } from './context-window.mjs';

test('opens the owner page with only the owner id in the query', () => {
  assert.equal(buildContextWindowUrl('openchamber-ui://app/index.html?session=abc#x', 'a1b2c3d4-0000'), 'openchamber-ui://app/index.html?contextWindow=a1b2c3d4-0000');
  assert.equal(buildContextWindowUrl('http://localhost:5173/?settings=general', 'a1b2c3d4-0000'), 'http://localhost:5173/?contextWindow=a1b2c3d4-0000');
});

test('accepts only window ids the renderer makes', () => {
  assert.equal(isContextWindowOwnerId('6f1c2a7e-8b1d-4c3a-9f00-123456789abc'), true);
  assert.equal(isContextWindowOwnerId('short'), false);
  assert.equal(isContextWindowOwnerId('../etc/passwd'), false);
  assert.equal(isContextWindowOwnerId(42), false);
});

test('reads saved state and drops broken bounds', () => {
  assert.deepEqual(
    readContextWindowState({ owners: ['a1b2c3d4-0000'], bounds: { x: 10, y: 20, width: 800, height: 600, maximized: true } }),
    { owners: ['a1b2c3d4-0000'], bounds: { x: 10, y: 20, width: 800, height: 600, maximized: true } },
  );
  assert.deepEqual(readContextWindowState({ owners: 'yes', bounds: { x: 'a', y: 0, width: 1, height: 1 } }), { owners: [], bounds: null });
  assert.deepEqual(readContextWindowState(undefined), { owners: [], bounds: null });
  assert.equal(
    readContextWindowState({ owners: [], bounds: { x: 10, y: 20, width: 800, height: 600, maximized: true, boundsSource: 'normal' } }).bounds.boundsSource,
    'normal',
  );
  assert.equal(
    readContextWindowState({ owners: [], bounds: { x: 0, y: 0, width: 1600, height: 1000, maximized: false, fullscreen: true } }).bounds.fullscreen,
    true,
  );
});

test('detached direct panels keep the saved host for the endpoint the owner is using', () => {
  const ownerRuntime = { apiBaseUrl: 'https://fixture.test/first', runtimeKey: 'host:first' };
  const firstPanelRuntime = { apiBaseUrl: ownerRuntime.apiBaseUrl };
  const panelRuntime = { apiBaseUrl: 'https://fixture.test/second', relayHostId: '' };
  const hosts = [
    { id: 'first', url: ownerRuntime.apiBaseUrl },
    { id: 'second', url: 'https://fixture.test/', apiUrl: panelRuntime.apiBaseUrl, relay: {} },
  ];
  const detached = (runtime, reportedRuntimeKey) => inheritContextWindowRuntime(runtime, { ownerRuntime, reportedRuntimeKey, readHosts: () => hosts });

  assert.deepEqual(detached(panelRuntime, 'host:second'), { ...panelRuntime, runtimeKey: 'host:second' });
  const secondHostUrl = { apiBaseUrl: hosts[1].url };
  assert.deepEqual(detached(secondHostUrl, 'host:second'), { ...secondHostUrl, runtimeKey: 'host:second' });
  assert.deepEqual(detached(firstPanelRuntime), ownerRuntime);
  assert.deepEqual(detached(panelRuntime, 'host:first'), panelRuntime);
  assert.deepEqual(detached(firstPanelRuntime, 'host:second'), firstPanelRuntime);
  assert.deepEqual(detached(firstPanelRuntime, 'host:missing'), firstPanelRuntime);
  assert.deepEqual(inheritContextWindowRuntime(firstPanelRuntime, { ownerRuntime, reportedRuntimeKey: 'host:first', readHosts: () => [] }), firstPanelRuntime);
  assert.deepEqual(inheritContextWindowRuntime(firstPanelRuntime, { ownerRuntime, readHosts: () => [] }), firstPanelRuntime);
  const localRuntime = { apiBaseUrl: 'http://localhost:8000', runtimeKey: 'local' };
  const relayRuntime = { apiBaseUrl: '', relayHostId: 'second' };
  assert.deepEqual(detached(localRuntime, 'host:second'), localRuntime);
  assert.deepEqual(detached(relayRuntime, 'host:second'), relayRuntime);
});

test('a detached direct panel inherits a URL key only for a matching saved host', () => {
  const ownerRuntime = { apiBaseUrl: 'https://fixture.test/first', runtimeKey: 'host:first' };
  const hosts = [
    { id: 'first', url: ownerRuntime.apiBaseUrl },
    { id: 'second', url: 'https://fixture.test/', apiUrl: 'https://fixture.test/second' },
  ];
  const detached = (apiBaseUrl, reportedRuntimeKey) => inheritContextWindowRuntime(
    { apiBaseUrl }, { ownerRuntime, reportedRuntimeKey, readHosts: () => hosts },
  );
  const secondKey = 'url:https://fixture.test/second';
  const unknownUrl = 'https://fixture.test/unsaved';

  assert.deepEqual(detached(hosts[1].apiUrl, secondKey), { apiBaseUrl: hosts[1].apiUrl, runtimeKey: secondKey });
  assert.deepEqual(detached(hosts[0].url, secondKey), { apiBaseUrl: hosts[0].url });
  assert.deepEqual(detached(unknownUrl, `url:${unknownUrl}`), { apiBaseUrl: unknownUrl });
});

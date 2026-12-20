import { expect, test } from 'bun:test';
import { localRuntimeInfoResponse } from './localRuntimeInfo';

const REWIND = 'api.session-revert-conversation-only.v1';

const noCapabilities = () => Promise.reject(new Error('bridge closed'));

test('VS Code reports the capabilities its extension host read from OpenCode', async () => {
  const upstream = { capabilities: [REWIND], pendingCapabilities: [] };
  const response = await localRuntimeInfoResponse('/api/version', 'GET', undefined, async () => upstream);
  expect(await response?.json()).toEqual({
    status: 'ok', runtime: 'vscode', compatibility: { apiVersion: 1, minClientApiVersion: 1, ...upstream },
  });
});

test('VS Code leaves the capabilities unknown when the extension host does not answer', async () => {
  const failed = await localRuntimeInfoResponse('/api/version', 'GET', undefined, noCapabilities);
  expect(failed?.status).toBe(503);
  expect(await localRuntimeInfoResponse('/api/version', 'POST', undefined, noCapabilities)).toBeNull();
});

test('VS Code reports its local runtime identity', async () => {
  const response = await localRuntimeInfoResponse('/api/system/info', 'GET', {
    extensionVersion: '1.2.3', platform: 'test', arch: 'fixture',
  }, noCapabilities);
  expect(await response?.json()).toEqual({
    openchamberVersion: '1.2.3', runtime: 'vscode', platform: 'test', arch: 'fixture',
  });
});

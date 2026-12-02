import { describe, expect, test } from 'bun:test';
import { readUnsupportedOpenCodeProxy } from './openCodeProxyNotice';

describe('the OpenCode proxy warning', () => {
  test('appears only when the server says OpenCode runs on a Node that cannot use the proxy', () => {
    expect(readUnsupportedOpenCodeProxy({ lastOpenCodeLaunchDiagnostics: { proxy: { state: 'unsupported-node', nodeVersion: '22.16.0' } } })).toEqual({ nodeVersion: '22.16.0' });
    expect(readUnsupportedOpenCodeProxy({ lastOpenCodeLaunchDiagnostics: { proxy: { state: 'env' } } })).toBeNull();
    expect(readUnsupportedOpenCodeProxy({ lastOpenCodeLaunchDiagnostics: { proxy: { state: 'none' } } })).toBeNull();
    expect(readUnsupportedOpenCodeProxy({ lastOpenCodeLaunchDiagnostics: null })).toBeNull();
  });
});

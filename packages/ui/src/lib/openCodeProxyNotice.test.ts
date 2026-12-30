import { describe, expect, test } from 'bun:test';
import { raiseWatchLimitCommand, readUnsupportedOpenCodeProxy } from './openCodeProxyNotice';

describe('the OpenCode proxy warning', () => {
  test('appears only when the server says OpenCode runs on a Node that cannot use the proxy', () => {
    expect(readUnsupportedOpenCodeProxy({ openCodeProxy: { state: 'unsupported-node', nodeVersion: '22.16.0' } })).toEqual({ nodeVersion: '22.16.0' });
    expect(readUnsupportedOpenCodeProxy({ openCodeProxy: { state: 'env' } })).toBeNull();
    expect(readUnsupportedOpenCodeProxy({ openCodeProxy: null })).toBeNull();
    expect(readUnsupportedOpenCodeProxy({ lastOpenCodeLaunchDiagnostics: { proxy: { state: 'unsupported-node', nodeVersion: '22.16.0' } } })).toBeNull();
  });
});

describe('the command that raises the file watcher limit', () => {
  test('at least doubles the limit the machine has', () => {
    expect(raiseWatchLimitCommand(128)).toBe('echo fs.inotify.max_user_instances=1024 | sudo tee /etc/sysctl.d/99-openchamber.conf && sudo sysctl -p /etc/sysctl.d/99-openchamber.conf');
    expect(raiseWatchLimitCommand(null)).toContain('max_user_instances=1024 ');
    expect(raiseWatchLimitCommand(2048)).toContain('max_user_instances=4096 ');
  });
});

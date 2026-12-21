import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { serverCapabilities } from '@/lib/opencode/server-capabilities';
import { ChildStoreManager } from './child-store';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { createUpstreamStreamHandler } from './session-reconnect-recovery';
import { notifyStreamDisconnect } from './stream-gap';

let childStores: ChildStoreManager | undefined;
afterEach(() => childStores?.disposeAll());

test('a paired-machine stream gap invalidates only that machine capability scope', () => {
  childStores = new ChildStoreManager();
  const invalidate = spyOn(serverCapabilities, 'invalidateLocation');
  const markHistoryStale = mock();
  const handler = createUpstreamStreamHandler('runtime', childStores, { markHistoryStale }, () => undefined);
  try {
    handler({ kind: 'node', nodeId: 'aaaaaaaaaaaa', status: 'gap', wasReady: true });
    expect(invalidate.mock.calls).toEqual([['/nodes/aaaaaaaaaaaa']]);
    expect(markHistoryStale).toHaveBeenCalledTimes(1);
  } finally {
    invalidate.mockRestore();
  }
});

test('an isolated-space stream connect or gap invalidates only that space capability scope', () => {
  childStores = new ChildStoreManager();
  const invalidate = spyOn(serverCapabilities, 'invalidateLocation');
  const markHistoryStale = mock();
  const handler = createUpstreamStreamHandler('runtime', childStores, { markHistoryStale }, () => undefined);
  try {
    handler({ kind: 'space', spaceId: 'a1b2c3d4e5f6', status: 'connected', wasReady: false });
    handler({ kind: 'space', spaceId: 'a1b2c3d4e5f6', status: 'gap', wasReady: true });
    handler({ kind: 'space', spaceId: 'a1b2c3d4e5f6', status: 'disconnected', wasReady: true });
    expect(invalidate.mock.calls).toEqual([['/spaces/a1b2c3d4e5f6'], ['/spaces/a1b2c3d4e5f6'], ['/spaces/a1b2c3d4e5f6']]);
    expect(markHistoryStale).toHaveBeenCalledTimes(1);
  } finally {
    invalidate.mockRestore();
  }
});

test('host stream disconnect invalidates cached capability on the active runtime only', () => {
  const invalidate = spyOn(serverCapabilities, 'invalidate');
  try {
    notifyStreamDisconnect('unrelated-runtime');
    expect(invalidate.mock.calls).toEqual([]);
    notifyStreamDisconnect(getRuntimeKey());
    expect(invalidate.mock.calls).toEqual([[]]);
  } finally {
    invalidate.mockRestore();
  }
});

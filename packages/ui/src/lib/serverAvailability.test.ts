import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { useConfigStore } from '@/stores/useConfigStore';
import { markMiniChatWindow } from './miniChatWindow';
import { checkServerAvailability, startServerAvailabilityWatch, unansweredHealthVerdict, useServerAvailabilityStore } from './serverAvailability';

const health = (body: Record<string, unknown>) => Response.json({ status: 'ok', ...body });

describe('the server-unavailable screen', () => {
  let fetchSpy: ReturnType<typeof spyOn> | null = null;
  const answer = (respond: () => Promise<Response>) => {
    fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(respond);
  };

  beforeEach(() => {
    useConfigStore.setState({ isConnected: false, hasEverConnected: true });
    useServerAvailabilityStore.setState({ unavailable: null, checking: false });
  });

  afterEach(async () => {
    fetchSpy?.mockRestore();
    fetchSpy = null;
    useConfigStore.setState({ isConnected: true });
    await checkServerAvailability();
  });

  test('says OpenChamber does not answer when its own health request fails', async () => {
    answer(async () => { throw new TypeError('Failed to fetch'); });
    await checkServerAvailability();
    expect(useServerAvailabilityStore.getState().unavailable).toBe('server');
  });

  test('says OpenCode does not answer when OpenChamber reports it stopped', async () => {
    answer(async () => health({ openCodeRunning: false, isOpenCodeReady: false, lastOpenCodeError: 'exited before serving (code 1)' }));
    await checkServerAvailability();
    expect(useServerAvailabilityStore.getState().unavailable).toBe('opencode');
  });

  test('stays away while OpenCode is still starting or already answers', async () => {
    answer(async () => health({ openCodeRunning: true, isOpenCodeReady: false, lastOpenCodeError: null }));
    await checkServerAvailability();
    expect(useServerAvailabilityStore.getState().unavailable).toBeNull();
    fetchSpy?.mockRestore();
    answer(async () => health({ openCodeRunning: true, isOpenCodeReady: true }));
    await checkServerAvailability();
    expect(useServerAvailabilityStore.getState().unavailable).toBeNull();
  });

  test('leaves as soon as the connection is back, whatever the last check said', async () => {
    useServerAvailabilityStore.setState({ unavailable: 'server' });
    useConfigStore.setState({ isConnected: true });
    await checkServerAvailability();
    expect(useServerAvailabilityStore.getState().unavailable).toBeNull();
  });
});

describe('an unanswered health check', () => {
  test('is a local server still starting while the desktop window has never heard from it, and a dead server otherwise', () => {
    expect(unansweredHealthVerdict(true)).toBe('starting');
    expect(unansweredHealthVerdict(false)).toBe('server');
  });
});

test('Mini Chat checks an outage without running the proxy warning on connect', async () => {
  const connected = useConfigStore.getState().isConnected;
  const read = spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Fixture offline'));
  markMiniChatWindow();
  useConfigStore.setState({ isConnected: true });
  const stop = startServerAvailabilityWatch();
  try {
    expect(read).not.toHaveBeenCalled();
    useConfigStore.setState({ isConnected: false });
    await checkServerAvailability();
    expect(read).toHaveBeenCalledTimes(1);
    expect(useServerAvailabilityStore.getState().unavailable).toBe('server');
  } finally {
    stop();
    useConfigStore.setState({ isConnected: connected });
    read.mockRestore();
  }
});

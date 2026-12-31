import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import type { Session } from '@/lib/opencode/model';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { markMiniChatWindow, resetMiniChatWindowForTests } from '@/lib/miniChatWindow';
import { syncDesktopSettings } from '@/lib/persistence';
import { switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { markHostSettingsApplied } from '@/lib/settings/appliedHostSettings';
import { getSafeStorage, listStorageKeys } from '@/stores/utils/safeStorage';
import { useSessionUIStore } from '@/sync/session-ui-store';
import * as retention from '@/sync/session-retention';
import { useSessionAutoCleanup } from './useSessionAutoCleanup';

const day = 86_400_000;
let now = 1_800_000_000_000;
let dom: ReturnType<typeof installHookTestDom>;
let root: Root;
let run: ReturnType<typeof spyOn<typeof retention, 'runSessionRetentionCleanup'>>;
const Cleanup = () => { useSessionAutoCleanup(); return null; };
const setVisibility = (value: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value });
};
const fire = async (type: string) => { await act(async () => { window.dispatchEvent(new Event(type)); }); };
const mount = async () => { await act(async () => root.render(<Cleanup />)); };

beforeEach(() => {
  dom = installHookTestDom();
  root = createRoot(dom.container);
  spyOn(Date, 'now').mockImplementation(() => now);
  for (const key of listStorageKeys(getSafeStorage())) {
    if (key.startsWith('openchamber.sessionRetention.')) getSafeStorage().removeItem(key);
  }
  run = spyOn(retention, 'runSessionRetentionCleanup').mockImplementation(async () => {
    useUIStore.setState({ autoDeleteLastRunAt: Date.now() });
    return { completedIds: [], failedIds: [], action: 'delete' };
  });
  useGlobalSessionsStore.setState({ status: 'ready', hasLoaded: true });
  useSessionUIStore.setState({ isLoading: false });
  useUIStore.setState({ autoDeleteEnabled: true, autoDeleteAfterDays: 3, autoDeleteLastRunAt: now - 2 * day });
  markHostSettingsApplied();
  setVisibility('visible');
});

afterEach(async () => {
  await act(async () => root.unmount());
  mock.restore();
  Reflect.deleteProperty(document, 'visibilityState');
  dom.restore();
});

test('runs at launch, then waits for someone to use an app left open', async () => {
  await mount();
  expect(run).toHaveBeenCalledTimes(1);

  now += 2 * day;
  await act(async () => useUIStore.setState({ autoDeleteAfterDays: 4 }));
  expect(run).toHaveBeenCalledTimes(1);

  await fire('keydown');
  expect(run).toHaveBeenCalledTimes(2);
});

test('a failed run backs off in memory instead of retrying on every activity toggle', async () => {
  spyOn(console, 'error').mockImplementation(() => {});
  run.mockImplementation(async () => {
    retention.useSessionRetentionRunStore.setState({ isRunning: true });
    retention.useSessionRetentionRunStore.setState({ isRunning: false });
    throw new Error('offline');
  });
  await mount();
  expect(run).toHaveBeenCalledTimes(1);

  await fire('keydown');
  expect(run).toHaveBeenCalledTimes(1);

  now += day;
  await fire('keydown');
  expect(run).toHaveBeenCalledTimes(2);
});

test('turning cleanup off and on again retries a failed run without waiting a day', async () => {
  spyOn(console, 'error').mockImplementation(() => {});
  run.mockImplementation(async () => { throw new Error('offline'); });
  await mount();
  await act(async () => useUIStore.setState({ autoDeleteEnabled: false }));
  await act(async () => useUIStore.setState({ autoDeleteEnabled: true }));
  expect(run).toHaveBeenCalledTimes(2);

  await fire('keydown');
  expect(run).toHaveBeenCalledTimes(2);
});

test('a run that fails after cleanup was turned off and on does not hold back the next one', async () => {
  spyOn(console, 'error').mockImplementation(() => {});
  let failFirst = (_error: Error) => {};
  const first = new Promise<never>((_resolve, reject) => { failFirst = reject; });
  run.mockImplementationOnce(() => {
    retention.useSessionRetentionRunStore.setState({ isRunning: true });
    return first;
  });
  await mount();
  await act(async () => useUIStore.setState({ autoDeleteEnabled: false }));
  await act(async () => useUIStore.setState({ autoDeleteEnabled: true }));
  expect(run).toHaveBeenCalledTimes(1);

  // The rejection lands before the render that sees the run as finished.
  await act(async () => {
    failFirst(new Error('offline'));
    await first.catch(() => {});
    await Promise.resolve();
    retention.useSessionRetentionRunStore.setState({ isRunning: false });
  });
  expect(run).toHaveBeenCalledTimes(2);
});

test('a window opened in the background runs only once it is shown', async () => {
  setVisibility('hidden');
  await mount();
  await fire('focus');
  expect(run).toHaveBeenCalledTimes(0);

  setVisibility('visible');
  await fire('visibilitychange');
  expect(run).toHaveBeenCalledTimes(1);
});

test('turning cleanup on long after launch runs it right away', async () => {
  useUIStore.setState({ autoDeleteEnabled: false });
  await mount();
  now += day;
  await fire('pointerdown');
  await act(async () => useUIStore.setState({ autoDeleteEnabled: true }));
  expect(run).toHaveBeenCalledTimes(1);
});

test('the count shown in Settings leaves out sessions of other machines', async () => {
  const session = (id: string, directory: string, age: number): Session => ({
    id, directory, projectID: 'project', title: id, cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: now - 90 * day, updated: now - age * day },
  });
  const own = Array.from({ length: 6 }, (_, index) => session(`own-${index}`, '/project', 40 + index));
  useGlobalSessionsStore.getState().applySnapshot(
    [...own, session('other', '/nodes/0123456789ab/project', 60)], [],
  );
  useUIStore.setState({ autoDeleteEnabled: false, sessionRetentionOnlyArchived: false });
  let counted: string[] = [];
  const Count = () => { counted = useSessionAutoCleanup({ autoRun: false }).candidates; return null; };
  await act(async () => root.render(<Count />));
  expect(counted).toEqual(['own-5']);
});

test('runs after a switch to a host that is due', async () => {
  const connect = (key: string) => switchRuntimeEndpoint({ apiBaseUrl: `https://${key}.test`, runtimeKey: key });
  connect('host-b');
  retention.recordRetentionRun({ ranAt: now - 2 * day, absences: [], cutoffDays: 3 });
  connect('host-a');
  retention.recordRetentionRun({ ranAt: now, absences: [], cutoffDays: 3 });
  run.mockImplementation(async () => {
    retention.recordRetentionRun({ ranAt: Date.now(), absences: [], cutoffDays: 3 });
    useUIStore.setState({ autoDeleteLastRunAt: Date.now() });
    return { completedIds: [], failedIds: [], action: 'delete' };
  });
  markHostSettingsApplied();
  await mount();
  expect(run).toHaveBeenCalledTimes(0);

  await act(async () => {
    connect('host-b');
    markHostSettingsApplied();
    useGlobalSessionsStore.setState({ status: 'loading' });
  });
  await act(async () => useGlobalSessionsStore.setState({ status: 'ready' }));
  expect(run).toHaveBeenCalledTimes(1);
});

describe('after a switch to a due host', () => {
  let respond: () => Response;
  const initial = useUIStore.getState();

  beforeEach(async () => {
    spyOn(console, 'warn').mockImplementation(() => {});
    spyOn(globalThis, 'fetch').mockImplementation(async () => respond());
    respond = () => new Response(null, { status: 503 });
    const connect = (key: string) => switchRuntimeEndpoint({ apiBaseUrl: `https://${key}.test`, runtimeKey: key });
    connect('settings-b');
    retention.recordRetentionRun({ ranAt: now - 2 * day, absences: [], cutoffDays: 3 });
    connect('settings-a');
    retention.recordRetentionRun({ ranAt: now, absences: [], cutoffDays: 3 });
    markHostSettingsApplied();
    await mount();
    await act(async () => {
      connect('settings-b');
      useGlobalSessionsStore.setState({ status: 'loading' });
    });
    await act(async () => useGlobalSessionsStore.setState({ status: 'ready' }));
  });

  afterEach(async () => {
    await act(async () => useUIStore.setState(initial, true));
  });

  test('nothing runs while its settings are pending or failed, then they decide', async () => {
    await fire('keydown');
    expect(run).toHaveBeenCalledTimes(0);

    await act(async () => syncDesktopSettings());
    await fire('keydown');
    expect(run).toHaveBeenCalledTimes(0);

    respond = () => Response.json({ autoDeleteEnabled: true, autoDeleteAfterDays: 90 });
    let daysAtRun = 0;
    run.mockImplementation(async () => {
      daysAtRun = useUIStore.getState().autoDeleteAfterDays;
      retention.recordRetentionRun({ ranAt: Date.now(), absences: [], cutoffDays: 90 });
      return { completedIds: [], failedIds: [], action: 'archive' };
    });
    await act(async () => syncDesktopSettings());
    expect(run).toHaveBeenCalledTimes(1);
    expect(daysAtRun).toBe(90);
  });

  test('a host that has cleanup off is left alone', async () => {
    respond = () => Response.json({});
    await act(async () => syncDesktopSettings());
    await fire('keydown');
    expect(useUIStore.getState().autoDeleteEnabled).toBe(false);
    expect(run).toHaveBeenCalledTimes(0);
  });
});

describe('in a mini chat window', () => {
  let loadSessions: ReturnType<typeof mock<() => Promise<{ activeSessions: Session[]; archivedSessions: Session[] }>>>;
  const initial = useGlobalSessionsStore.getState().loadSessions;
  const { sessionWorkEnabled, sessionWorkAutoDoneDays } = useUIStore.getState();

  beforeEach(() => {
    markMiniChatWindow();
    loadSessions = mock(async () => ({ activeSessions: [], archivedSessions: [] }));
    useGlobalSessionsStore.setState({ loadSessions });
  });

  afterEach(async () => {
    await act(async () => useUIStore.setState({ sessionWorkEnabled, sessionWorkAutoDoneDays }));
    useGlobalSessionsStore.setState({ loadSessions: initial });
    resetMiniChatWindowForTests();
  });

  test('automatic cleanup is left to the app window', async () => {
    await mount();
    await fire('keydown');
    expect(run).toHaveBeenCalledTimes(0);
  });

  test('cleanup that is due does not load the complete session list', async () => {
    useGlobalSessionsStore.setState({ status: 'idle', hasLoaded: false });
    useUIStore.setState({ sessionWorkEnabled: true, sessionWorkAutoDoneDays: 0 });
    await mount();
    await fire('keydown');
    expect(loadSessions).toHaveBeenCalledTimes(0);
  });

  test('closing old work that is due still loads the list', async () => {
    useGlobalSessionsStore.setState({ status: 'idle', hasLoaded: false });
    useUIStore.setState({ sessionWorkEnabled: true, sessionWorkAutoDoneDays: 7 });
    await mount();
    expect(loadSessions).toHaveBeenCalledTimes(1);
  });
});

import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import type { Session } from '@/lib/opencode/model';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { getSafeStorage } from '@/stores/utils/safeStorage';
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
  getSafeStorage().removeItem('openchamber.sessionRetention.clock');
  run = spyOn(retention, 'runSessionRetentionCleanup').mockImplementation(async () => {
    useUIStore.setState({ autoDeleteLastRunAt: Date.now() });
    return { completedIds: [], failedIds: [], action: 'delete' };
  });
  useGlobalSessionsStore.setState({ status: 'ready', hasLoaded: true });
  useSessionUIStore.setState({ isLoading: false });
  useUIStore.setState({ autoDeleteEnabled: true, autoDeleteAfterDays: 3, autoDeleteLastRunAt: now - 2 * day });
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

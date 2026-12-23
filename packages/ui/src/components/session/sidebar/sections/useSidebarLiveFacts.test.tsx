import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import type { SyncEvent } from '@/lib/opencode/events';
import type { Session } from '@/lib/opencode/model';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { backgroundImageRevision, replaceImageJobs, resetBackgroundImages } from '@/sync/background-images';
import { applyBackgroundShellEvents, resetBackgroundShells } from '@/sync/background-shells';
import { replaceGlobalSessionStatusById, setSessionParentResolver } from '@/sync/global-session-status';
import { applyPrWatches, resetPrWatchesForRuntimeSwitch } from '@/sync/pr-watch';
import { setWorkflowRunningSessions } from '@/sync/workflow-activity';
import { installHookTestDom } from '../test-utils/testDom';
import { readSidebarClock, useSidebarLiveFacts } from './useSidebarLiveFacts';
import { buildSidebarWorkFacts, type SidebarLiveFacts } from './workFacts';

// `time.idle` is stamped however much work the turn left running.
const finished = (id: string, parentID?: string): Session => ({
  id, parentID, projectID: 'p', directory: '/repo', title: id, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 2, idle: 2 },
});

const shellStarted: SyncEvent = {
  type: 'shell.started',
  properties: { shell: { id: 'sh_1', sessionID: 'waiting', command: 'sleep 300', file: '/tmp/sh_1.out', startedAt: 1 } },
};
const shellEnded: SyncEvent = { type: 'shell.ended', properties: { shellID: 'sh_1', end: { kind: 'exited', status: 'exited', exit: 0 }, endedAt: 2 } };

const reset = () => {
  useGlobalSessionsStore.getState().resetForRuntimeSwitch();
  replaceGlobalSessionStatusById(new Map());
  resetBackgroundImages();
  resetBackgroundShells();
  resetPrWatchesForRuntimeSwitch();
  setWorkflowRunningSessions([]);
  setSessionParentResolver(() => undefined);
};

let dom: ReturnType<typeof installHookTestDom>;
let root: ReturnType<typeof createRoot>;
let facts: SidebarLiveFacts;

const Harness = () => {
  facts = useSidebarLiveFacts(true);
  return null;
};

const expectWaiting = () => {
  expect(facts.unreadIds.has('waiting')).toBe(false);
  expect(facts.activeIds.has('waiting')).toBe(true);
  // A finished session beside it stays unread.
  expect(facts.unreadIds.has('finished')).toBe(true);
};

beforeEach(async () => {
  reset();
  dom = installHookTestDom();
  root = createRoot(dom.container);
  useGlobalSessionsStore.getState().upsertSessions([finished('waiting'), finished('finished')]);
  await act(async () => root.render(<Harness />));
  expect([...facts.unreadIds].sort()).toEqual(['finished', 'waiting']);
  expect(facts.activeIds.size).toBe(0);
});

afterEach(async () => {
  await act(async () => root.unmount());
  dom.restore();
  reset();
});

test('a session idling on a background command is running until it ends, then unread', async () => {
  await act(async () => applyBackgroundShellEvents('/repo', [shellStarted]));
  expectWaiting();

  await act(async () => applyBackgroundShellEvents('/repo', [shellEnded]));
  expect(facts.unreadIds.has('waiting')).toBe(true);
  expect(facts.activeIds.has('waiting')).toBe(false);
});

test('a session leaves the waits-for-you section only while its video is running', async () => {
  const session = {
    ...finished('waiting'),
    metadata: { openchamber: { turnSigns: { forMessageID: 'msg_a', at: 2, waits_reader: true } } },
  };
  const sectionFacts = () => buildSidebarWorkFacts(
    { kind: 'session', key: 'session:waiting', projectId: 'p', rootSessionId: session.id },
    {
      sessionById: new Map([[session.id, session]]), childrenMap: new Map(), runKeyBySessionId: new Map(),
      live: facts, planSessionIds: new Set(), folderByMember: new Map(), doneHintEnabled: true,
    },
  );
  expect(sectionFacts()).toMatchObject({ waitingOnYou: true, running: false });
  await act(async () => replaceImageJobs([{
    kind: 'video', id: 'video_1', sessionID: session.id, path: 'clip.mp4', startedAt: Date.now(),
  }], backgroundImageRevision()));
  expect(sectionFacts()).toMatchObject({ waitingOnYou: false, running: true });
  await act(async () => replaceImageJobs([], backgroundImageRevision()));
  expect(sectionFacts()).toMatchObject({ waitingOnYou: true, running: false });
});

test('a session idling on a background subagent is running until it ends, then unread', async () => {
  await act(async () => {
    useGlobalSessionsStore.getState().upsertSessions([finished('child', 'waiting')]);
    setSessionParentResolver((id) => (id === 'child' ? 'waiting' : undefined));
    replaceGlobalSessionStatusById(new Map([['child', { directory: '/repo', status: { type: 'busy' } }]]));
  });
  expectWaiting();

  await act(async () => replaceGlobalSessionStatusById(new Map()));
  expect(facts.unreadIds.has('waiting')).toBe(true);
});

test('a session whose idle subagent waits on a background command stays active until the command ends', async () => {
  await act(async () => {
    useGlobalSessionsStore.getState().upsertSessions([finished('child', 'waiting')]);
    setSessionParentResolver((id) => (id === 'child' ? 'waiting' : undefined));
    applyBackgroundShellEvents('/repo', [{
      type: 'shell.started',
      properties: { shell: { id: 'sh_child', sessionID: 'child', command: 'sleep 300', file: '/tmp/sh_child.out', startedAt: 1 } },
    }]);
  });
  expectWaiting();

  await act(async () => applyBackgroundShellEvents('/repo', [{
    type: 'shell.ended',
    properties: { shellID: 'sh_child', end: { kind: 'exited', status: 'exited', exit: 0 }, endedAt: 2 },
  }]));
  expect(facts.unreadIds.has('waiting')).toBe(true);
  expect(facts.activeIds.has('waiting')).toBe(false);
});

test('a session idling on a workflow run or its pull request is running', async () => {
  await act(async () => setWorkflowRunningSessions(['waiting']));
  expectWaiting();
  await act(async () => setWorkflowRunningSessions([]));
  expect(facts.unreadIds.has('waiting')).toBe(true);

  await act(async () => applyPrWatches(1, 'waiting', [{
    sessionID: 'waiting', directory: '/repo', url: 'https://example.test/pr/1', number: 1, title: 'PR', status: 'pending', startedAt: 1,
  }]));
  expectWaiting();
});

test('the sidebar clock moves to the new local day when the time zone changes within the same hour', () => {
  const zone = process.env.TZ;
  try {
    // 00:20 on Nov 26 in New York is 21:20 on Nov 25 in Los Angeles: same absolute hour start.
    const now = Date.UTC(2026, 10, 26, 5, 20);
    process.env.TZ = 'America/New_York';
    const newYork = readSidebarClock(null, now);
    expect(readSidebarClock(newYork, now)).toBe(newYork);
    process.env.TZ = 'America/Los_Angeles';
    const losAngeles = readSidebarClock(newYork, now);
    expect(losAngeles.hourStart).toBe(newYork.hourStart);
    expect(losAngeles.dayStart).toBe(newYork.dayStart - 21 * 3_600_000);
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});

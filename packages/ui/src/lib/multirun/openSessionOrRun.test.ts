import { afterEach, expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { multiRunGroupKey, withMultiRunMembership } from './identity';
import { openSessionOrRun } from './openSessionOrRun';

const group = { kind: 'id' as const, id: '0b6f3f1e-7d2a-4a8e-9c1d-2f4e6a8b0c1d' };
const session = (id: string, archived?: number): Session => ({
  id, projectID: 'project', directory: `/worktrees/${id}`, title: id,
  cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: archived ? { created: 1, updated: 1, archived } : { created: 1, updated: 1 },
});
const lane = (id: string, archived?: number): Session => ({
  ...session(id, archived),
  metadata: withMultiRunMembership({}, { version: 1, sessionID: id, group, groupSlug: 'plan', role: 'run', providerID: 'lab', modelID: id }),
});

const openedChats: string[] = [];
const openChat = (sessionId: string) => { openedChats.push(sessionId); };

afterEach(() => {
  openedChats.length = 0;
  useUIStore.getState().setRunOverviewKey(null);
  useGlobalSessionsStore.setState({ activeSessions: [], archivedSessions: [] });
});

test('a lane of a live run opens the run overview', () => {
  useGlobalSessionsStore.setState({ activeSessions: [lane('lane-a'), lane('lane-b')] });
  openSessionOrRun('lane-a', openChat);
  expect(useUIStore.getState().runOverviewKey).toBe(multiRunGroupKey(group, 'plan'));
  expect(openedChats).toEqual([]);
});

test('the run still opens when the linked first lane was archived and two others live', () => {
  useGlobalSessionsStore.setState({ activeSessions: [lane('lane-b'), lane('lane-c')], archivedSessions: [lane('lane-a', 2)] });
  openSessionOrRun('lane-a', openChat);
  expect(useUIStore.getState().runOverviewKey).toBe(multiRunGroupKey(group, 'plan'));
  expect(openedChats).toEqual([]);
});

test('after Keep the kept chat opens, whichever lane was linked; an ordinary session opens its own chat', () => {
  useGlobalSessionsStore.setState({ activeSessions: [session('solo'), lane('kept')], archivedSessions: [lane('linked', 2), lane('other', 2)] });
  openSessionOrRun('linked', openChat);
  openSessionOrRun('kept', openChat);
  openSessionOrRun('solo', openChat);
  expect(useUIStore.getState().runOverviewKey).toBeNull();
  expect(openedChats).toEqual(['kept', 'kept', 'solo']);
});

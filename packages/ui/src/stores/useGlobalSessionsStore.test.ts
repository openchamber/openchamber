import { beforeEach, describe, expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';

import {
  isGlobalSessionDeferrableUpdate,
  resolveGlobalSessionDirectory,
  useGlobalSessionsStore,
} from './useGlobalSessionsStore';

type SessionExtra = Partial<Session> & {
  directory?: string | null;
  project?: { worktree?: string | null } | null;
};

const buildSession = (title: string, extra: SessionExtra = {}): Session => ({
  id: 'ses_1',
  projectID: 'project',
  directory: '',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  title,
  time: { created: 1, updated: 2 },
  ...extra,
} as Session);

describe('useGlobalSessionsStore', () => {
  beforeEach(() => {
    useGlobalSessionsStore.setState({
      activeSessions: [],
      archivedSessions: [],
      sessionsByDirectory: new Map(),
      entityById: new Map(),
      structure: {
        activeSessionIds: [],
        activeRootIds: [],
        activeChildrenByParentId: new Map(),
        allChildrenByParentId: new Map(),
        activeIdsByDirectory: new Map(),
      },
      hasLoaded: false,
      status: 'idle',
    });
  });

  test('updates an existing session when its title changes', () => {
    useGlobalSessionsStore.getState().upsertSession(buildSession('First'));
    useGlobalSessionsStore.getState().upsertSession(buildSession('Second'));

    expect(useGlobalSessionsStore.getState().activeSessions[0]?.title).toBe('Second');
  });

  test('preserves directory metadata when a live update omits it', () => {
    useGlobalSessionsStore.getState().upsertSession(buildSession('Session A', { directory: '/repo/app' }));
    useGlobalSessionsStore.getState().upsertSession(buildSession('Session B', {
      time: { created: 1, updated: 3 },
    }));

    const session = useGlobalSessionsStore.getState().activeSessions[0];
    expect(resolveGlobalSessionDirectory(session)).toBe('/repo/app');
    expect(useGlobalSessionsStore.getState().sessionsByDirectory.get('/repo/app')?.[0]?.id).toBe('ses_1');
  });

  test('preserves raw directory metadata when a live update only has project worktree', () => {
    useGlobalSessionsStore.getState().upsertSession(buildSession('Session A', { directory: '/repo/app' }));
    useGlobalSessionsStore.getState().upsertSession(buildSession('Session B', {
      project: { worktree: '/repo/app' },
      time: { created: 1, updated: 3 },
    }));

    const session = useGlobalSessionsStore.getState().activeSessions[0] as Session & { directory?: string | null };
    expect(session.directory).toBe('/repo/app');
    expect(resolveGlobalSessionDirectory(session)).toBe('/repo/app');
  });

  test('trusts explicit incoming raw directory metadata', () => {
    useGlobalSessionsStore.getState().upsertSession(buildSession('Session A', { directory: '/repo/app' }));
    useGlobalSessionsStore.getState().upsertSession(buildSession('Session B', {
      directory: '/repo/app-worktree',
      time: { created: 1, updated: 3 },
    }));

    expect(resolveGlobalSessionDirectory(useGlobalSessionsStore.getState().activeSessions[0])).toBe('/repo/app-worktree');
    expect(useGlobalSessionsStore.getState().sessionsByDirectory.get('/repo/app')).toBe(undefined);
    expect(useGlobalSessionsStore.getState().sessionsByDirectory.get('/repo/app-worktree')?.[0]?.id).toBe('ses_1');
  });

  test('preserves directory metadata when moving a session to archived', () => {
    useGlobalSessionsStore.getState().upsertSession(buildSession('Session A', { directory: '/repo/app' }));
    useGlobalSessionsStore.getState().upsertSession(buildSession('Session B', {
      time: { created: 1, updated: 3, archived: 4 },
    }));

    expect(useGlobalSessionsStore.getState().activeSessions).toEqual([]);
    expect(resolveGlobalSessionDirectory(useGlobalSessionsStore.getState().archivedSessions[0])).toBe('/repo/app');
  });

  test('preserves the opposite session-list reference during an upsert', () => {
    const active = buildSession('https://share.example/active');
    const archived = buildSession('https://share.example/archived', {
      id: 'ses_archived',
      time: { created: 1, updated: 2, archived: 3 },
    });
    useGlobalSessionsStore.getState().applySnapshot([active], [archived]);

    const archivedSessions = useGlobalSessionsStore.getState().archivedSessions;
    useGlobalSessionsStore.getState().upsertSession(buildSession('https://share.example/active-updated', {
      time: { created: 1, updated: 3 },
    }));
    expect(useGlobalSessionsStore.getState().archivedSessions).toBe(archivedSessions);

    const activeSessions = useGlobalSessionsStore.getState().activeSessions;
    const structure = useGlobalSessionsStore.getState().structure;
    useGlobalSessionsStore.getState().upsertSession({
      ...archived,
      time: { created: 1, updated: 4, archived: 3 },
    });
    expect(useGlobalSessionsStore.getState().activeSessions).toBe(activeSessions);
    expect(useGlobalSessionsStore.getState().structure).toBe(structure);
  });

  test('keeps and publishes at once a record whose only change is the start of an execution', () => {
    const ended = buildSession('Session', { time: { created: 1, updated: 2, idle: 2 } });
    const started = buildSession('Session', { time: { created: 1, updated: 2, idle: 2, busy: 5 } });
    useGlobalSessionsStore.getState().applySnapshot([ended], []);
    useGlobalSessionsStore.getState().applySnapshot([started], []);

    expect(useGlobalSessionsStore.getState().entityById.get('ses_1')?.time.busy).toBe(5);
    // With a newer `updated` it must not wait with the recency-only updates either.
    expect(isGlobalSessionDeferrableUpdate(ended, { ...started, time: { ...started.time, updated: 3 } })).toBe(false);
  });

  test('applies a batch of session upserts in one store publication', () => {
    let publications = 0;
    const unsubscribe = useGlobalSessionsStore.subscribe(() => {
      publications += 1;
    });

    useGlobalSessionsStore.getState().upsertSessions([
      buildSession('Session A'),
      buildSession('Session B', { id: 'ses_2' }),
    ]);

    unsubscribe();
    expect(useGlobalSessionsStore.getState().activeSessions.map((session) => session.id)).toEqual(['ses_2', 'ses_1']);
    expect(publications).toBe(1);
  });

  test('indexes a large batch of subagents in one store publication', () => {
    const parent = buildSession('https://share.example/parent', { id: 'ses_parent' });
    const children = Array.from({ length: 1_000 }, (_, index) => buildSession(
      `https://share.example/child-${index}`,
      { id: `ses_child_${index}`, parentID: parent.id },
    ));
    let publications = 0;
    const unsubscribe = useGlobalSessionsStore.subscribe(() => {
      publications += 1;
    });

    useGlobalSessionsStore.getState().upsertSessions([parent, ...children]);

    unsubscribe();
    const state = useGlobalSessionsStore.getState();
    expect(publications).toBe(1);
    expect(state.structure.activeRootIds).toEqual([parent.id]);
    expect(state.structure.activeChildrenByParentId.get(parent.id)?.length).toBe(1_000);
  });

  test('preserves hierarchy references for entity-only updates', () => {
    const parent = buildSession('https://share.example/parent', { id: 'ses_parent', directory: '/repo' });
    const child = buildSession('https://share.example/child', {
      id: 'ses_child',
      directory: '/repo',
      parentID: parent.id,
    });
    useGlobalSessionsStore.getState().upsertSessions([parent, child]);
    const previous = useGlobalSessionsStore.getState();
    const previousChildren = previous.structure.activeChildrenByParentId.get(parent.id);

    useGlobalSessionsStore.getState().upsertSession({
      ...child,
      title: 'Renamed child',
      time: { ...child.time, updated: 3 },
    });

    const next = useGlobalSessionsStore.getState();
    expect(next.structure).toBe(previous.structure);
    expect(next.structure.activeChildrenByParentId.get(parent.id)).toBe(previousChildren);
    expect(next.entityById.get(child.id)?.title).toBe('Renamed child');
  });

  test('newer records of listed sessions leave the same state as listing them from scratch', () => {
    const review = { openchamber: { kind: 'review', originalSessionID: 'ses_original' } };
    const listed = [
      buildSession('Original', { id: 'ses_original', directory: '/repo' }),
      buildSession('Review', { id: 'ses_review', directory: '/repo', metadata: review }),
      buildSession('Plain', { id: 'ses_plain', directory: '/other' }),
      buildSession('Old', { id: 'ses_old', directory: '/repo', time: { created: 1, updated: 2, archived: 2 } }),
    ];
    const store = useGlobalSessionsStore.getState();
    store.upsertSessions(listed);
    const before = useGlobalSessionsStore.getState();
    expect([...before.reviewTransferBySessionId]).toEqual([['ses_review', 'review-to-original']]);

    const check = (changed: Session[]) => {
      const ids = useGlobalSessionsStore.getState().activeSessions.map((session) => session.id);
      store.upsertSessions(changed);
      const after = useGlobalSessionsStore.getState();
      expect(after.activeSessions.map((session) => session.id)).toEqual(ids);
      for (const session of changed) {
        expect(after.entityById.get(session.id)).toBe(session);
        expect((session.time.archived ? after.archivedSessions : after.activeSessions).filter((entry) => entry === session)).toHaveLength(1);
      }
      return after;
    };

    const plain = check([
      { ...listed[2], title: 'Plain again', time: { created: 1, updated: 9 } },
      { ...listed[3], title: 'Old again' },
    ]);
    expect(plain.reviewTransferBySessionId).toBe(before.reviewTransferBySessionId);
    expect(plain.sessionsByDirectory.get('/other')?.[0]?.title).toBe('Plain again');

    expect(check([{ ...listed[1], metadata: {} }]).reviewTransferBySessionId.size).toBe(0);
    expect([...check([{ ...listed[1], metadata: review }]).reviewTransferBySessionId]).toEqual([['ses_review', 'review-to-original']]);
  });

  test('updates only affected hierarchy buckets when a session is reparented', () => {
    const parentA = buildSession('Session A', { id: 'ses_parent_a' });
    const parentB = buildSession('Session B', { id: 'ses_parent_b' });
    const parentC = buildSession('https://share.example/c', { id: 'ses_parent_c' });
    const child = buildSession('https://share.example/child', { id: 'ses_child', parentID: parentA.id });
    const unrelatedChild = buildSession('https://share.example/other', { id: 'ses_other', parentID: parentC.id });
    useGlobalSessionsStore.getState().upsertSessions([parentA, parentB, parentC, child, unrelatedChild]);
    const previous = useGlobalSessionsStore.getState().structure;
    const unrelatedBucket = previous.activeChildrenByParentId.get(parentC.id);

    useGlobalSessionsStore.getState().upsertSession({ ...child, parentID: parentB.id });

    const next = useGlobalSessionsStore.getState().structure;
    expect(next).not.toBe(previous);
    expect(next.activeChildrenByParentId.get(parentA.id)).toBe(undefined);
    expect([...next.activeChildrenByParentId.get(parentB.id) ?? []]).toEqual([child.id]);
    expect(next.activeChildrenByParentId.get(parentC.id)).toBe(unrelatedBucket);
  });

  test('applies ordered mixed mutations in one publication', () => {
    const original = buildSession('https://share.example/original', { id: 'ses_original' });
    useGlobalSessionsStore.getState().upsertSession(original);
    let publications = 0;
    const unsubscribe = useGlobalSessionsStore.subscribe(() => {
      publications += 1;
    });

    useGlobalSessionsStore.getState().applySessionMutations([
      { type: 'upsert', session: buildSession('https://share.example/temporary', { id: 'ses_temporary' }) },
      { type: 'remove', sessionId: original.id },
      { type: 'remove', sessionId: 'ses_temporary' },
      { type: 'upsert', session: buildSession('https://share.example/final', { id: 'ses_final' }) },
    ]);

    unsubscribe();
    const state = useGlobalSessionsStore.getState();
    expect(publications).toBe(1);
    expect(state.activeSessions.map((session) => session.id)).toEqual(['ses_final']);
    expect(state.structure.activeRootIds).toEqual(['ses_final']);
  });
});

describe('isGlobalSessionDeferrableUpdate', () => {
  test('accepts an updated timestamp while preserving omitted directory metadata', () => {
    const existing = buildSession('Session', {
      directory: '/repo/app',
      time: { created: 1, updated: 2 },
    });
    const incoming = buildSession('Session', {
      time: { created: 1, updated: 3 },
    });

    expect(isGlobalSessionDeferrableUpdate(existing, incoming)).toBe(true);
  });

  test('rejects title and archive changes as structural updates', () => {
    const existing = buildSession('Session', { time: { created: 1, updated: 2 } });
    const renamed = buildSession('Session', {
      title: 'Renamed',
      time: { created: 1, updated: 3 },
    });
    const archived = buildSession('Session', {
      time: { created: 1, updated: 3, archived: 4 },
    });

    expect(isGlobalSessionDeferrableUpdate(existing, renamed)).toBe(false);
    expect(isGlobalSessionDeferrableUpdate(existing, archived)).toBe(false);
  });

  test('rejects a parent change as a structural update', () => {
    const existing = buildSession('Session', { parentID: 'parent-a', time: { created: 1, updated: 2 } });
    const reparented = buildSession('Session', { parentID: 'parent-b', time: { created: 1, updated: 3 } });

    expect(isGlobalSessionDeferrableUpdate(existing, reparented)).toBe(false);
  });

  test('defers spend, which every step of a turn changes, even without a new updated time', () => {
    const existing = buildSession('Session', { time: { created: 1, updated: 2 } });
    const respent = buildSession('Session', { cost: 5, time: { created: 1, updated: 3 } });
    const retokened = buildSession('Session', {
      tokens: { input: 1, output: 2, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 1, updated: 2 },
    });

    expect(isGlobalSessionDeferrableUpdate(existing, respent)).toBe(true);
    expect(isGlobalSessionDeferrableUpdate(existing, retokened)).toBe(true);
  });

  test('rejects a selection change and an unchanged record', () => {
    const existing = buildSession('Session', { time: { created: 1, updated: 2 } });
    const reselected = buildSession('Session', {
      model: { providerID: 'p', id: 'm' },
      time: { created: 1, updated: 3 },
    });

    expect(isGlobalSessionDeferrableUpdate(existing, reselected)).toBe(false);
    expect(isGlobalSessionDeferrableUpdate(existing, buildSession('Session', { time: { created: 1, updated: 2 } }))).toBe(false);
  });
});

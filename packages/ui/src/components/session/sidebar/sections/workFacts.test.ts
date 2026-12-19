import { describe, expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';
import type { SessionNode } from '../types';
import { buildSidebarWorkFacts, EMPTY_SIDEBAR_LIVE_FACTS } from './workFacts';
import { EMPTY_SIDEBAR_SECTION_FILTER, matchesSidebarSectionFilter, type SidebarSectionFilter } from '@/lib/sidebarSections';

const session = (metadata: Session['metadata']): Session => ({
  id: 's1', projectID: 'p', directory: '/p', title: 'Nightly triage', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 2 }, metadata,
});

const factsFor = (record: Session, doneHintEnabled = true) => buildSidebarWorkFacts(
  { kind: 'session', key: 'session:s1', projectId: 'p', rootSessionId: 's1' },
  { sessionById: new Map([['s1', record]]), childrenMap: new Map(), runKeyBySessionId: new Map(), live: EMPTY_SIDEBAR_LIVE_FACTS, planSessionIds: new Set(), planKnownProjectIds: new Set(), folderByMember: new Map([['s1', { folderId: 'folder', projectId: 'p' }]]), doneHintEnabled },
);

describe('buildSidebarWorkFacts', () => {
  test('a session names the folder holding it', () => {
    expect(factsFor(session({})).folderId).toBe('folder');
  });

  test('a session with more children than one call takes arguments still reads', () => {
    const root = session({});
    const child: Session = { ...root, id: 'child', parentID: 's1', cost: 2 };
    const facts = buildSidebarWorkFacts(
      { kind: 'session', key: 'session:s1', projectId: 'p', rootSessionId: 's1' },
      { sessionById: new Map([['s1', root], ['child', child]]), childrenMap: new Map([['s1', Array.from({ length: 1_000_000 }, () => child)]]), runKeyBySessionId: new Map(), live: EMPTY_SIDEBAR_LIVE_FACTS, planSessionIds: new Set(), planKnownProjectIds: new Set(), folderByMember: new Map(), doneHintEnabled: true },
    );
    expect(facts.kind).toBe('session');
  });

  test('a disabled hint leaves a looks-done session out of the state', () => {
    const hinted = session({ openchamber: { work: { state: 'open', suggestDoneAt: 5 } } });
    expect(factsFor(hinted).looksDone).toBe(true);
    expect(factsFor(hinted, false).looksDone).toBe(false);
  });

  test('a worktree is filed in its own pin list and in each list one of its top-level sessions is pinned to', () => {
    const pinnedTo = (id: string, list: string | null, parentID?: string): SessionNode => ({
      session: { ...session(list ? { openchamber: { pinned: list === 'pinned' ? { at: 1 } : { at: 1, list } } } : {}), id, parentID },
      children: [],
      worktree: null,
    });
    const factsOfWorktree = (sessions: SessionNode[], pin: { pinnedAt?: number; pinList?: string } = {}) => buildSidebarWorkFacts(
      {
        kind: 'group', key: 'p:wt', projectId: 'p',
        group: {
          id: 'wt', label: 'wt', branch: 'feature', description: null, isMain: false, directory: '/wt',
          worktree: { path: '/wt', projectDirectory: '/p', branch: 'feature', label: 'wt', ...pin }, sessions,
        },
      },
      { sessionById: new Map(), childrenMap: new Map(), runKeyBySessionId: new Map(), live: EMPTY_SIDEBAR_LIVE_FACTS, planSessionIds: new Set(), folderByMember: new Map(), doneHintEnabled: true },
    );

    expect(factsOfWorktree([pinnedTo('a', null)]).pins).toEqual([]);
    // Pinned from the session's own menu, the worktree joins the list even though the worktree itself is not pinned.
    expect(factsOfWorktree([pinnedTo('a', 'release'), pinnedTo('b', null)]).pins).toEqual(['release']);
    expect(factsOfWorktree([pinnedTo('a', 'pinned')]).pins).toEqual(['pinned']);
    expect([...factsOfWorktree([pinnedTo('a', 'release')], { pinnedAt: 5, pinList: 'later' }).pins].sort()).toEqual(['later', 'release']);
    expect(factsOfWorktree([], { pinnedAt: 5 }).pins).toEqual(['pinned']);
    // A subagent's pin does not file the worktree.
    expect(factsOfWorktree([pinnedTo('child', 'release', 'a')]).pins).toEqual([]);
  });

  test('a session updated into a new record is read again', () => {
    const before = session({ openchamber: { kind: 'scheduled' } });
    expect(factsFor(before)).toMatchObject({ scheduled: true, lead: false, inWork: false });
    expect(factsFor(before)).toMatchObject({ scheduled: true, lead: false, inWork: false });
    const after = session({ openchamber: { kind: 'scheduled', lead: { at: 2 }, work: { state: 'open', at: 3 } } });
    expect(factsFor(after)).toMatchObject({ scheduled: true, lead: true, inWork: true });
  });

  test('a running child excludes its open parent even while that child needs an answer', () => {
    const root = session({ openchamber: { work: { state: 'open', at: 3 } } });
    const child = { ...session({}), id: 'child', parentID: root.id };
    const live = { ...EMPTY_SIDEBAR_LIVE_FACTS, activeIds: new Set(['child']), blockingIds: new Set(['child']) };
    const context = { sessionById: new Map([[root.id, root], [child.id, child]]), childrenMap: new Map([[root.id, [child]]]),
      runKeyBySessionId: new Map<string, string>(), live, planSessionIds: new Set<string>(), planKnownProjectIds: new Set<string>(), folderByMember: new Map(), doneHintEnabled: true };
    const ref = { kind: 'session' as const, key: 'session:s1', projectId: 'p', rootSessionId: root.id };
    const filter: SidebarSectionFilter = { ...EMPTY_SIDEBAR_SECTION_FILTER, work: ['in-work'],
      exclude: { ...EMPTY_SIDEBAR_SECTION_FILTER, states: ['running'] } };
    const waiting = buildSidebarWorkFacts(ref, context);
    expect(waiting).toMatchObject({ inWork: true, running: true, needsAnswer: true });
    expect(matchesSidebarSectionFilter(filter, waiting, 4)).toBe(false);
    expect(matchesSidebarSectionFilter(filter, buildSidebarWorkFacts(ref, { ...context, live: EMPTY_SIDEBAR_LIVE_FACTS }), 4)).toBe(true);
  });
});

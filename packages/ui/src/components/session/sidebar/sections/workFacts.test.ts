import { describe, expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';
import { buildSidebarWorkIndex, findWorkFolderId } from '../works/sidebarWorks';
import type { SessionGroup, SessionNode } from '../types';
import { buildSidebarWorkFacts, EMPTY_SIDEBAR_LIVE_FACTS } from './workFacts';
import { EMPTY_SIDEBAR_SECTION_FILTER, matchesSidebarSectionFilter, type SidebarSectionFilter } from '@/lib/sidebarSections';

const session = (metadata: Session['metadata']): Session => ({
  id: 's1', projectID: 'p', directory: '/p', title: 'Nightly triage', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 2 }, metadata,
});

const factsFor = (record: Session, doneHintEnabled = true, activeIds: ReadonlySet<string> = new Set()) => buildSidebarWorkFacts(
  { kind: 'session', key: 'session:s1', projectId: 'p', rootSessionId: 's1' },
  { sessionById: new Map([['s1', record]]), childrenMap: new Map(), runKeyBySessionId: new Map(), live: { ...EMPTY_SIDEBAR_LIVE_FACTS, activeIds }, planSessionIds: new Set(), planKnownProjectIds: new Set(), folderByMember: new Map([['s1', { folderId: 'folder', projectId: 'p' }]]), doneHintEnabled },
);

describe('buildSidebarWorkFacts', () => {
  test('session display inherits worktree filters without matching a sibling title', () => {
    const record = session({});
    const sibling = { ...session({}), id: 's2', title: 'Billing audit' };
    const group: SessionGroup = {
      id: 'wt', label: 'Release notes', branch: 'fix/relay', description: null, isMain: false, directory: '/wt',
      worktree: { path: '/wt', projectDirectory: '/p', branch: 'fix/relay', label: 'Release notes', pinnedAt: 10, pinList: 'named' },
      sessions: [record, sibling].map((session) => ({ session, children: [], worktree: null })),
    };
    const index = buildSidebarWorkIndex([{ project: { id: 'p', normalizedPath: '/p' }, groups: [group] }], true);
    const ref = index.bySessionId.get('s1');
    if (!ref) throw new Error('Expected projected session');
    const folderByMember = new Map([['worktree:/wt', { folderId: 'work-folder', projectId: 'p' }]]);
    expect(findWorkFolderId(ref, folderByMember)).toBe('work-folder');
    const facts = buildSidebarWorkFacts(ref, {
      sessionById: new Map([['s1', record], ['s2', sibling]]), childrenMap: new Map(), runKeyBySessionId: new Map(),
      live: EMPTY_SIDEBAR_LIVE_FACTS, planSessionIds: new Set(), folderByMember, doneHintEnabled: true,
    });
    expect(facts).toMatchObject({ kind: 'session', pins: ['named'], folderId: 'work-folder' });
    const matches = (text: string, exclude?: string) => matchesSidebarSectionFilter({
      ...EMPTY_SIDEBAR_SECTION_FILTER, text: [text],
      exclude: { ...EMPTY_SIDEBAR_SECTION_FILTER, text: exclude ? [exclude] : [] },
    }, facts, 4);
    const worktrees: SidebarSectionFilter = { ...EMPTY_SIDEBAR_SECTION_FILTER, kinds: ['worktree'] };
    expect(matchesSidebarSectionFilter(worktrees, facts, 4)).toBe(true);
    expect(matchesSidebarSectionFilter({ ...worktrees, text: ['Nightly triage'] }, facts, 4)).toBe(true);
    expect(matchesSidebarSectionFilter({ ...worktrees, text: ['Billing audit'] }, facts, 4)).toBe(false);
    expect(matchesSidebarSectionFilter({ ...worktrees, work: ['done'] }, facts, 4)).toBe(false);
    expect(matchesSidebarSectionFilter({ ...worktrees, work: ['done'] }, Object.create(facts, { done: { value: true } }), 4)).toBe(true);
    const notWorktree = { ...EMPTY_SIDEBAR_SECTION_FILTER, text: ['Nightly triage'], exclude: worktrees };
    expect(matchesSidebarSectionFilter(notWorktree, facts, 4)).toBe(false);
    expect(matchesSidebarSectionFilter(notWorktree, factsFor(record), 4)).toBe(true);
    expect(matches('fix/relay')).toBe(true);
    expect(matches('Release notes')).toBe(true);
    expect(matches('Nightly triage')).toBe(true);
    expect(matches('Nightly triage', 'fix/relay')).toBe(false);
    expect(matches('Billing audit')).toBe(false);
    folderByMember.set('s1', { folderId: 'own-folder', projectId: 'p' });
    expect(findWorkFolderId(ref, folderByMember)).toBe('own-folder');
  });
  test('an explicit session pin list takes precedence over its projected worktree pin', () => {
    const record = session({ openchamber: { pinned: { at: 1, list: 'reviews' } } });
    const originGroup: SessionGroup = {
      id: 'wt', label: 'topic', branch: 'topic', description: null, isMain: false, directory: '/wt',
      worktree: { path: '/wt', projectDirectory: '/p', branch: 'topic', label: 'topic', pinnedAt: 10 },
      sessions: [{ session: record, children: [], worktree: null }],
    };
    expect(buildSidebarWorkFacts(
      { kind: 'session', key: 'session:s1', projectId: 'p', rootSessionId: 's1', originGroup },
      { sessionById: new Map([['s1', record]]), childrenMap: new Map(), runKeyBySessionId: new Map(), live: EMPTY_SIDEBAR_LIVE_FACTS, planSessionIds: new Set(), folderByMember: new Map(), doneHintEnabled: true },
    ).pins).toEqual(['reviews']);
  });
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

  test("a lead's open question needs an answer, on a connected machine too, and its subsessions' digests do not", () => {
    const asking = (answered: string[] = []): Session['metadata'] => ({ openchamber: { lead: {
      at: 1, answered, digest: { questions: [{ id: 'license', title: 'Which license?', about: '', question: '', options: [], at: 7 }], updatedAt: 7 },
    } } });
    const needsAnswerOnly = { ...EMPTY_SIDEBAR_SECTION_FILTER, states: ['needs-answer' as const] };
    const lead = session(asking());
    expect(factsFor(lead).needsAnswer).toBe(true);
    expect(matchesSidebarSectionFilter(needsAnswerOnly, factsFor(lead), 4)).toBe(true);
    expect(factsFor({ ...lead, directory: '/nodes/f0f00f5875a1/srv/app' }).needsAnswer).toBe(true);
    expect(factsFor(lead, true, new Set(['s1']))).toMatchObject({ needsAnswer: true, running: true });
    expect(factsFor(session(asking(['license@7']))).needsAnswer).toBe(false);
    expect(factsFor(session(asking(['license@3']))).needsAnswer).toBe(true);
    expect(factsFor({ ...lead, time: { created: 1, updated: 2, archived: 3 } }).needsAnswer).toBe(false);
    const root = session({});
    const child: Session = { ...lead, id: 'child', parentID: 's1' };
    expect(buildSidebarWorkFacts(
      { kind: 'session', key: 'session:s1', projectId: 'p', rootSessionId: 's1' },
      { sessionById: new Map([['s1', root], ['child', child]]), childrenMap: new Map([['s1', [child]]]), runKeyBySessionId: new Map(), live: EMPTY_SIDEBAR_LIVE_FACTS, planSessionIds: new Set(), folderByMember: new Map(), doneHintEnabled: true },
    ).needsAnswer).toBe(false);
  });

  test('a session with a running linked /btw session reads as running', () => {
    const record = session({ openchamber: { btwSessionID: 'btw' } });
    expect(factsFor(record, true, new Set(['btw']))).toMatchObject({ running: true });
    expect(factsFor(record, true, new Set())).toMatchObject({ running: false });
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

  test('waits for the reader only for a top-level session with the sign that is not running', () => {
    const turnSigns = { forMessageID: 'msg_a', at: 2, waits_reader: true };
    const signed = session({ openchamber: { turnSigns } });
    const sibling: Session = { ...session({}), id: 's2' };
    const child: Session = { ...signed, id: 'child', parentID: 's1' };
    const factsOfGroup = (records: Session[], activeIds: string[]) => buildSidebarWorkFacts(
      {
        kind: 'group', key: 'p:wt', projectId: 'p',
        group: { id: 'wt', label: 'wt', branch: 'f', description: null, isMain: false, directory: '/wt', worktree: null, sessions: records.map((record) => ({ session: record, children: [], worktree: null })) },
      },
      { sessionById: new Map(), childrenMap: new Map(), runKeyBySessionId: new Map(), live: { ...EMPTY_SIDEBAR_LIVE_FACTS, activeIds: new Set(activeIds) }, planSessionIds: new Set(), folderByMember: new Map(), doneHintEnabled: true },
    ).waitingOnYou;

    expect(factsOfGroup([signed], [])).toBe(true);
    // A running subagent keeps its parent in the running ids.
    expect(factsOfGroup([signed], ['s1'])).toBe(false);
    expect(factsOfGroup([signed, sibling], ['s2'])).toBe(true);
    expect(factsOfGroup([sibling, child], [])).toBe(false);
    expect(factsOfGroup([], [])).toBe(false);
  });
});

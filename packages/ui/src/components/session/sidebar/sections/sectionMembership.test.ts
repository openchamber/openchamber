import { describe, expect, test } from 'bun:test';
import { attentionFocusSection, EMPTY_SIDEBAR_SECTION_FILTER, type CustomSidebarSection, type SidebarWorkFacts } from '@/lib/sidebarSections';
import { matchesProjectedSection } from '../list/sessionRowProjection';
import { buildSidebarWorkIndex, orderSidebarWorks, type SidebarWorkRef } from '../works/sidebarWorks';
import { buildSidebarWorkFacts, EMPTY_SIDEBAR_LIVE_FACTS } from './workFacts';
import type { SessionNode } from '../types';
import { isChatListedInPinSections, resolveSidebarSectionMembership, resolveVisibleSidebarSections, type VisibleSidebarSection } from './sectionMembership';

const ref = (id: string, projectId = 'p1'): SidebarWorkRef => ({ kind: 'session', key: `session:${id}`, projectId, rootSessionId: id });

const facts = (overrides: Partial<SidebarWorkFacts> = {}): SidebarWorkFacts => ({
  kind: 'session', inWorktree: false, projectId: 'p1', folderId: null, pins: [], inWork: false, done: false, running: false, needsAnswer: false,
  unread: false, failed: false, looksDone: false, waitingOnYou: false, hasPr: false, hasIssue: false, hasTrackerItem: false, hasPlan: false, planKnown: true, hasGoal: false, lastActivityAt: 0, texts: [], lead: false, scheduled: false, ...overrides,
});

const section = (id: string, overrides: Partial<CustomSidebarSection> = {}): CustomSidebarSection => ({
  kind: 'custom', id, name: id, grouping: 'time', filter: EMPTY_SIDEBAR_SECTION_FILTER, claims: false, hideWhenEmpty: true, ...overrides,
});

const custom = (definition: CustomSidebarSection): VisibleSidebarSection => ({ kind: 'custom', section: definition, preview: false });

describe('resolveSidebarSectionMembership', () => {
  test('Sessions filters roots independently when sibling work is done, settled or snoozed', () => {
    const node = (id: string, state: 'open' | 'done', parentID?: string): SessionNode => ({
      session: {
        id, parentID, title: id, projectID: 'p1', directory: '/wt', cost: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        time: { created: 1, updated: 2 }, metadata: { openchamber: { work: { state } } },
      },
      worktree: null, children: [],
    });
    const worker = node('worker', 'done', 'working');
    const working = { ...node('working', 'open'), children: [worker] };
    // Both lifecycle actions store Done until the archive or wake runs.
    const roots = [node('inbox', 'open'), working, node('done', 'done'), node('settled', 'done'), node('snoozed', 'done')];
    const index = buildSidebarWorkIndex([{ project: { id: 'p1', normalizedPath: '/repo' }, groups: [{
      id: 'wt', label: 'wt', branch: 'topic', description: null, isMain: false, directory: '/wt', sessions: roots,
      worktree: { path: '/wt', projectDirectory: '/repo', branch: 'topic', label: 'topic' },
    }] }], true);
    const sessions = [...roots, worker].map((item) => item.session);
    const result = resolveSidebarSectionMembership({
      sections: [
        custom(section('Inbox', { filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, work: ['in-work'], states: ['needs-answer'] } })),
        custom(section('Working', { filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, work: ['in-work'], states: ['running'] } })),
        custom(section('Done', { filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, work: ['done'] } })),
      ],
      all: orderSidebarWorks(sessions, index, () => true), pinned: [], work: [], isPinned: () => false,
      projectIds: new Set(['p1']), now: 1000,
      factsOf: (entry) => buildSidebarWorkFacts(entry, {
        sessionById: new Map(sessions.map((record) => [record.id, record])), childrenMap: new Map([['working', [worker.session]]]),
        live: { ...EMPTY_SIDEBAR_LIVE_FACTS, activeIds: new Set(['worker']), blockingIds: new Set(['inbox']) },
        runKeyBySessionId: new Map(), planSessionIds: new Set(), folderByMember: new Map(), doneHintEnabled: true,
      }),
    });
    const keys = (name: string) => result.custom.get(name)?.map((entry) => entry.key);
    expect(keys('Inbox')).toEqual(['session:inbox']);
    expect(keys('Working')).toEqual(['session:working']);
    expect(keys('Done')).toEqual(['session:done', 'session:settled', 'session:snoozed']);
  });

  test('a projected worktree fallback appears only in sections that select its pin list', () => {
    const worktree: SidebarWorkRef = {
      kind: 'group', key: 'p1:wt', projectId: 'p1',
      group: {
        id: 'wt', label: 'wt', branch: 'wt', description: null, isMain: false, directory: '/wt',
        worktree: { path: '/wt', projectDirectory: '/repo', branch: 'wt', label: 'wt', pinnedAt: 1, pinList: 'waiting' },
        sessions: [{
          session: {
            id: 'a', title: 'a', directory: '/wt', projectID: 'p1', cost: 0,
            tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
            time: { created: 1, updated: 1 },
          },
          worktree: null,
          children: [],
        }],
      },
    };
    const result = resolveSidebarSectionMembership({
      sections: [
        custom(section('waiting', { filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, pins: ['waiting'] } })),
        custom(section('project', { filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, projectIds: ['p1'] } })),
      ],
      pinned: [], work: [], isPinned: () => true, all: [ref('a'), worktree], projectIds: new Set(['p1']),
      factsOf: (entry) => facts({ pins: [entry.kind === 'group' ? 'waiting' : 'reviews'] }),
      isEligible: (entry, pins) => matchesProjectedSection(true, entry, pins), now: 1_000,
    });
    expect(result.custom.get('waiting')).toEqual([worktree]);
    expect(result.custom.get('project')).toEqual([ref('a')]);
  });

  const running = new Set(['a', 'b']);
  const factsOf = (work: SidebarWorkRef): SidebarWorkFacts => facts({
    running: work.kind === 'session' && running.has(work.rootSessionId),
    projectId: work.projectId,
  });
  const resolve = (sections: VisibleSidebarSection[], pinned: SidebarWorkRef[] = [], work: SidebarWorkRef[] = []) => resolveSidebarSectionMembership({
    sections, pinned, work, isPinned: (entry) => pinned.some((pin) => pin.key === entry.key), all: [ref('a'), ref('b'), ref('c', 'p2')], projectIds: new Set(['p1', 'p2']), factsOf, now: 1_000,
  });

  test('a section that takes its works out of their projects still leaves them to the other sections', () => {
    const result = resolve([
      custom(section('first', { claims: true, filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, states: ['running'] } })),
      custom(section('second', { filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, states: ['running'] } })),
    ]);
    expect(result.custom.get('first')?.map((work) => work.key)).toEqual(['session:a', 'session:b']);
    expect(result.custom.get('second')?.map((work) => work.key)).toEqual(['session:a', 'session:b']);
    expect([...result.claimedKeys]).toEqual(['session:a', 'session:b']);
  });

  test('a section that asks for nothing lists nothing', () => {
    const result = resolve([custom(section('blank', { claims: true }))]);
    expect(result.custom.get('blank')).toEqual([]);
    expect(result.claimedKeys.size).toBe(0);
  });

  test('exclusion-only sections match independently and claim only matching works', () => {
    const result = resolve([
      custom(section('idle', { claims: true, filter: { ...EMPTY_SIDEBAR_SECTION_FILTER,
        exclude: { ...EMPTY_SIDEBAR_SECTION_FILTER, states: ['running'] } } })),
      custom(section('all', { filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, projectIds: ['p1', 'p2'] } })),
    ]);
    expect(result.custom.get('idle')?.map((work) => work.key)).toEqual(['session:c']);
    expect(result.custom.get('all')?.map((work) => work.key)).toEqual(['session:a', 'session:b', 'session:c']);
    expect([...result.claimedKeys]).toEqual(['session:c']);
  });

  test('a section that does not claim lets its works through and only lists them', () => {
    const result = resolve([
      custom(section('first', { filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, states: ['running'] } })),
      custom(section('second', { filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, states: ['running'] } })),
    ]);
    expect(result.custom.get('second')?.length).toBe(2);
    expect(result.claimedKeys.size).toBe(0);
  });

  test('Pinned that leaves its works in place lists them in their projects too', () => {
    const result = resolve([{ kind: 'pinned', claims: false }, { kind: 'work', claims: true }], [ref('a')], [ref('b')]);
    expect(result.pinned.map((work) => work.key)).toEqual(['session:a']);
    expect(result.work.map((work) => work.key)).toEqual(['session:b']);
    expect([...result.claimedKeys]).toEqual(['session:b']);
  });

  test('a pinned work in work shows in both, and only Pinned decides whether it leaves its project', () => {
    const workFirst = resolve([{ kind: 'work', claims: true }, { kind: 'pinned', claims: false }], [ref('a')], [ref('a'), ref('b')]);
    expect(workFirst.pinned.map((work) => work.key)).toEqual(['session:a']);
    expect(workFirst.work.map((work) => work.key)).toEqual(['session:a', 'session:b']);
    expect([...workFirst.claimedKeys]).toEqual(['session:b']);
    const pinnedClaims = resolve([{ kind: 'pinned', claims: true }, { kind: 'work', claims: false }], [ref('a')], [ref('a'), ref('b')]);
    expect([...pinnedClaims.claimedKeys]).toEqual(['session:a']);
  });

  test('a pinned Chat leaves Chats exactly when a pinned project work leaves its project', () => {
    const chat: SidebarWorkRef = { kind: 'session', key: 'session:chat', projectId: null, rootSessionId: 'chat', chat: true };
    expect(resolve([{ kind: 'pinned', claims: false }], [chat]).claimedKeys.size).toBe(0);
    expect([...resolve([{ kind: 'pinned', claims: true }], [chat]).claimedKeys]).toEqual(['session:chat']);
  });

  test('In work lists what no shown section of the user\'s own lists, wherever it stands in the order', () => {
    const inWork = { kind: 'work', claims: true } as const;
    const client = custom(section('client', { filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, projectIds: ['p2'] } }));
    for (const sections of [[inWork, client], [client, inWork]]) {
      const result = resolve(sections, [], [ref('a'), ref('c', 'p2')]);
      expect(result.work.map((work) => work.key)).toEqual(['session:a']);
      expect(result.custom.get('client')?.map((work) => work.key)).toEqual(['session:c']);
      expect([...result.claimedKeys]).toEqual(['session:a']);
    }
    expect(resolve([inWork], [], [ref('a'), ref('c', 'p2')]).work.map((work) => work.key)).toEqual(['session:a', 'session:c']);
  });

  test('a section filtered by state leaves its works in In work, also with other conditions', () => {
    const result = resolve([
      custom(section('running', { filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, states: ['running'], projectIds: ['p1'] } })),
      { kind: 'work', claims: true },
    ], [], [ref('a')]);
    expect(result.custom.get('running')?.map((work) => work.key)).toEqual(['session:a', 'session:b']);
    expect(result.work.map((work) => work.key)).toEqual(['session:a']);
  });

  test('a section that excludes a state leaves its works in In work too', () => {
    const result = resolve([
      custom(section('idle', { filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, exclude: { ...EMPTY_SIDEBAR_SECTION_FILTER, states: ['running'] } } })),
      { kind: 'work', claims: true },
    ], [], [ref('a'), ref('c', 'p2')]);
    expect(result.custom.get('idle')?.map((work) => work.key)).toEqual(['session:c']);
    expect(result.work.map((work) => work.key)).toEqual(['session:a', 'session:c']);
  });

  test('a section that asks for nothing takes nothing from In work, and a group of projects neither', () => {
    const result = resolve([
      custom(section('blank')),
      custom(section('clients', { grouping: 'project', filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, projectIds: ['p1'] } })),
      { kind: 'work', claims: true },
    ], [], [ref('a')]);
    expect(result.work.map((work) => work.key)).toEqual(['session:a']);
  });

  test('a group of projects takes its projects from Projects only', () => {
    const result = resolve([
      custom(section('clients', { grouping: 'project', claims: true, filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, projectIds: ['p2', 'gone'] } })),
      custom(section('all', { filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, activity: 'any', projectIds: ['p1', 'p2'] } })),
    ]);
    expect(result.projectGroups.get('clients')).toEqual(['p2']);
    expect([...result.claimedProjectIds]).toEqual(['p2']);
    expect(result.custom.get('all')?.map((work) => work.key)).toEqual(['session:a', 'session:b', 'session:c']);
  });
});

describe('resolveVisibleSidebarSections', () => {
  const show = { chats: true, pinned: false, work: true };
  test('follows the saved order and the show toggles, and puts a new draft under Pinned', () => {
    const draft = section('draft');
    const visible = resolveVisibleSidebarSections({
      sections: [{ kind: 'builtin', id: 'chats' }, { kind: 'builtin', id: 'pinned' }, section('hidden'), { kind: 'builtin', id: 'work' }, { kind: 'builtin', id: 'projects' }],
      hiddenSections: ['hidden'],
      draft,
      draftIsNew: true,
      show: { ...show, pinned: true },
      keepWorkInPlace: true,
      keepPinnedInPlace: false,
      customSections: true,
      pages: true,
    });
    expect(visible).toEqual([
      { kind: 'chats' },
      { kind: 'pinned', claims: true },
      { kind: 'custom', section: draft, preview: true },
      { kind: 'work', claims: false },
      { kind: 'projects' },
    ]);
  });

  test('VS Code shows no section of the user\'s own', () => {
    const visible = resolveVisibleSidebarSections({
      sections: [section('mine'), { kind: 'builtin', id: 'projects' }],
      hiddenSections: [], draft: null, draftIsNew: false, show, keepWorkInPlace: false, keepPinnedInPlace: true, customSections: false, pages: false,
    });
    expect(visible).toEqual([{ kind: 'projects' }]);
  });

  test('Pages shows where the sidebar lists pages, unless hidden', () => {
    const sections = [{ kind: 'builtin', id: 'pages' }, { kind: 'builtin', id: 'projects' }] as const;
    const base = { draft: null, draftIsNew: false, show, keepWorkInPlace: false, keepPinnedInPlace: true, customSections: true };
    expect(resolveVisibleSidebarSections({ ...base, sections, hiddenSections: [], pages: true })).toEqual([{ kind: 'pages' }, { kind: 'projects' }]);
    expect(resolveVisibleSidebarSections({ ...base, sections, hiddenSections: ['pages'], pages: true })).toEqual([{ kind: 'projects' }]);
    expect(resolveVisibleSidebarSections({ ...base, sections, hiddenSections: [], pages: false })).toEqual([{ kind: 'projects' }]);
  });
});

describe('isChatListedInPinSections', () => {
  const pinSection = (pins: string[], overrides: Partial<CustomSidebarSection> = {}) => custom(section(pins.join(','), { filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, pins }, ...overrides }));
  const listed = (sections: VisibleSidebarSection[], pin: string | null, extra: Partial<SidebarWorkFacts> = {}) => (
    isChatListedInPinSections(sections, pin, () => facts({ projectId: null, pins: pin ? [pin] : [], ...extra }), 1_000)
  );

  test('Pinned lists a Chat on the default list only', () => {
    expect(listed([{ kind: 'pinned', claims: false }], 'pinned')).toBe(true);
    expect(listed([{ kind: 'pinned', claims: false }], 'later')).toBe(false);
    expect(listed([{ kind: 'pinned', claims: false }], null)).toBe(false);
  });

  test('a section with a Pins condition lists a Chat whose list and other conditions match', () => {
    expect(listed([pinSection(['later'])], 'later')).toBe(true);
    expect(listed([pinSection(['elsewhere'])], 'later')).toBe(false);
    expect(listed([pinSection(['later'], { filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, pins: ['later'], states: ['running'] } })], 'later')).toBe(false);
    expect(listed([pinSection(['later'], { grouping: 'project' })], 'later')).toBe(false);
  });

  test('a section without a Pins condition never lists a Chat', () => {
    expect(listed([custom(section('running', { filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, states: ['running'] } }))], 'pinned', { running: true })).toBe(false);
    expect(listed([{ kind: 'chats' }, { kind: 'work', claims: false }], 'pinned')).toBe(false);
  });
});

describe('the attention focus', () => {
  const visibleWith = (focus: CustomSidebarSection | null) => resolveVisibleSidebarSections({
    sections: [{ kind: 'builtin', id: 'chats' }, { kind: 'builtin', id: 'pinned' }, section('mine'), { kind: 'builtin', id: 'work' }, { kind: 'builtin', id: 'projects' }],
    hiddenSections: [],
    draft: null,
    draftIsNew: false,
    focus,
    show: { chats: true, pinned: true, work: true },
    keepWorkInPlace: false,
    keepPinnedInPlace: false,
    customSections: true,
    pages: false,
  });

  test('the focus is the Waiting on me template under one fixed id, and it stays when empty', () => {
    const focus = attentionFocusSection('Waiting on me');
    expect(focus.name).toBe('Waiting on me');
    expect(focus.filter.states).toEqual(['needs-answer', 'unread']);
    expect(focus.hideWhenEmpty).toBe(false);
    expect(attentionFocusSection('En attente').id).toBe(focus.id);
  });

  test('a focused list shows that one section and nothing else', () => {
    const focus = attentionFocusSection('Waiting on me');
    expect(visibleWith(focus)).toEqual([{ kind: 'custom', section: focus, preview: false, focus: true }]);
    expect(visibleWith(null).map((entry) => entry.kind)).toEqual(['chats', 'pinned', 'custom', 'work', 'projects']);
  });

  test('it lists the works and chats waiting on an answer or unread, where a saved section leaves chats to Chats', () => {
    const focus = attentionFocusSection('Waiting on me');
    const saved = { ...focus, id: 'saved' };
    const waiting = new Map([['a', { needsAnswer: true }], ['b', { unread: true }], ['c', { running: true }], ['chat', { unread: true }]]);
    const result = resolveSidebarSectionMembership({
      sections: [...visibleWith(focus), custom(saved)], pinned: [], work: [], isPinned: () => false,
      all: [ref('a'), ref('b'), ref('c', 'p2'), { kind: 'session', key: 'session:chat', projectId: null, rootSessionId: 'chat', chat: true }],
      projectIds: new Set(['p1', 'p2']),
      factsOf: (work) => facts({ ...(work.kind === 'session' ? waiting.get(work.rootSessionId) : undefined), projectId: work.projectId }),
      now: 1_000,
    });
    expect(result.custom.get(focus.id)?.map((work) => work.key)).toEqual(['session:a', 'session:b', 'session:chat']);
    expect(result.custom.get('saved')?.map((work) => work.key)).toEqual(['session:a', 'session:b']);
  });

  test('on a server with only Chats it lists the chats waiting on the user, and the cleared list gives Chats back', () => {
    const chat = (id: string): SidebarWorkRef => ({ kind: 'session', key: `session:${id}`, projectId: null, rootSessionId: id, chat: true });
    const waiting = new Map([['unread', { unread: true }], ['asking', { needsAnswer: true }]]);
    const membershipOf = (sections: VisibleSidebarSection[]) => resolveSidebarSectionMembership({
      sections, pinned: [], work: [], isPinned: () => false,
      all: [chat('unread'), chat('asking'), chat('read')], projectIds: new Set(),
      factsOf: (work) => facts({ ...(work.kind === 'session' ? waiting.get(work.rootSessionId) : undefined), projectId: null }),
      now: 1_000,
    });
    const focus = attentionFocusSection('Waiting on me');
    const focused = membershipOf(visibleWith(focus));
    expect(focused.custom.get(focus.id)?.map((work) => work.key)).toEqual(['session:unread', 'session:asking']);
    expect(focused.claimedKeys.size).toBe(0);

    expect(visibleWith(null).map((entry) => entry.kind)).toContain('chats');
    expect(membershipOf([custom({ ...focus, id: 'saved' })]).custom.get('saved')).toEqual([]);
  });
});

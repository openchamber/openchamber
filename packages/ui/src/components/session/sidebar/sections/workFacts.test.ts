import { describe, expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';
import { buildSidebarWorkFacts, EMPTY_SIDEBAR_LIVE_FACTS } from './workFacts';

const session = (metadata: Session['metadata']): Session => ({
  id: 's1', projectID: 'p', directory: '/p', title: 'Nightly triage', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 2 }, metadata,
});

const factsFor = (record: Session, doneHintEnabled = true) => buildSidebarWorkFacts(
  { kind: 'session', key: 'session:s1', projectId: 'p', rootSessionId: 's1' },
  { sessionById: new Map([['s1', record]]), childrenMap: new Map(), runKeyBySessionId: new Map(), live: EMPTY_SIDEBAR_LIVE_FACTS, planSessionIds: new Set(), folderByMember: new Map([['s1', { folderId: 'folder', projectId: 'p' }]]), doneHintEnabled },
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
      { sessionById: new Map([['s1', root], ['child', child]]), childrenMap: new Map([['s1', Array.from({ length: 1_000_000 }, () => child)]]), runKeyBySessionId: new Map(), live: EMPTY_SIDEBAR_LIVE_FACTS, planSessionIds: new Set(), folderByMember: new Map(), doneHintEnabled: true },
    );
    expect(facts.kind).toBe('session');
  });

  test('a disabled hint leaves a looks-done session out of the state', () => {
    const hinted = session({ openchamber: { work: { state: 'open', suggestDoneAt: 5 } } });
    expect(factsFor(hinted).looksDone).toBe(true);
    expect(factsFor(hinted, false).looksDone).toBe(false);
  });

  test('a session updated into a new record is read again', () => {
    const before = session({ openchamber: { kind: 'scheduled' } });
    expect(factsFor(before)).toMatchObject({ scheduled: true, lead: false, inWork: false });
    expect(factsFor(before)).toMatchObject({ scheduled: true, lead: false, inWork: false });
    const after = session({ openchamber: { kind: 'scheduled', lead: { at: 2 }, work: { state: 'open', at: 3 } } });
    expect(factsFor(after)).toMatchObject({ scheduled: true, lead: true, inWork: true });
  });
});

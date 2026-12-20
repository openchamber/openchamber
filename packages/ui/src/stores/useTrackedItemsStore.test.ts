import { beforeEach, describe, expect, test } from 'bun:test';
import { trackedItemKey, trackedItemRecordSchema, type TrackedItem, type TrackedThread } from '@/lib/trackedItems/model';
import { readTrackedIssueState, readTrackedPullVisualSummary, useTrackedItemsStore } from './useTrackedItemsStore';
import { getRuntimeKey } from '@/lib/runtime-switch';

const item: TrackedItem = { provider: 'gitlab', instance: 'https://gitlab.com', kind: 'pull', owner: 'group/sub', repo: 'app', number: 3 };
const pullState = (state: 'open' | 'merged', fetchedAt: number) => trackedItemRecordSchema.parse({
  key: trackedItemKey(item),
  item,
  state: { owner: 'group/sub', repo: 'app', number: 3, state, draft: false, title: 'MR', mergeable: null, mergeableState: null, checks: null },
  fetchedAt,
});

/** A GitHub PR linked to a session, as a sidebar row reads it. */
const linkedPull = (number: number) => ({
  item: { provider: 'github', instance: 'github.com', kind: 'pull', owner: 'acme', repo: 'app', number } satisfies TrackedThread<'pull'>,
  url: `https://github.com/acme/app/pull/${number}`,
  title: `PR ${number}`,
});

/** What the server pushes for that PR; every call parses a new state object. */
const pushedPull = (number: number, state: 'open' | 'merged', fetchedAt: number) => {
  const { item: pull, title } = linkedPull(number);
  const parsed = trackedItemRecordSchema.parse({
    key: trackedItemKey(pull),
    item: pull,
    state: { owner: 'acme', repo: 'app', number, state, draft: false, title, mergeable: true, mergeableState: 'clean', checks: null },
    fetchedAt,
  });
  if (!parsed) throw new Error('fixtures must parse');
  return parsed;
};

const readPull = (link: ReturnType<typeof linkedPull>) => readTrackedPullVisualSummary(useTrackedItemsStore.getState().records, link);

describe('tracked items store', () => {
  beforeEach(() => { useTrackedItemsStore.setState({ records: {} }); });

  test('keeps the newer answer when an older one lands after it', () => {
    const newer = pullState('merged', 200);
    const older = pullState('open', 100);
    if (!newer || !older) throw new Error('fixtures must parse');
    useTrackedItemsStore.getState().apply('runtime', [newer]);
    useTrackedItemsStore.getState().apply('runtime', [older]);
    const record = useTrackedItemsStore.getState().records[`runtime|${trackedItemKey(item)}`];
    expect(record?.type === 'pull' ? record.state?.state : null).toBe('merged');
  });

  test('reads a discussion the way an issue badge does: resolved is done, outdated is not planned, duplicate is duplicate', () => {
    const discussion: TrackedThread<'discussion'> = { provider: 'github', instance: 'github.com', kind: 'discussion', owner: 'acme', repo: 'app', number: 5 };
    const record = (state: string, fetchedAt: number) => trackedItemRecordSchema.parse({
      key: trackedItemKey(discussion),
      item: discussion,
      state: { owner: 'acme', repo: 'app', number: 5, title: 'Idea', state, answered: null },
      fetchedAt,
    });
    const read = () => readTrackedIssueState(useTrackedItemsStore.getState().records, discussion)?.state;
    for (const [state, issueState, at] of [['open', 'open', 1], ['resolved', 'completed', 2], ['outdated', 'not_planned', 3], ['duplicate', 'duplicate', 4]] as const) {
      const parsed = record(state, at);
      if (!parsed) throw new Error('fixtures must parse');
      useTrackedItemsStore.getState().apply(getRuntimeKey(), [parsed]);
      expect(read()).toBe(issueState);
      // The same held state reads as the same object, so selectors over it settle.
      const records = useTrackedItemsStore.getState().records;
      expect(readTrackedIssueState(records, discussion)).toBe(readTrackedIssueState(records, discussion));
    }
    // A state no discussion has is refused, never guessed.
    expect(record('merged', 5)).toBeNull();
  });

  test('a linked PR keeps its summary object while its state is unchanged, however many other linked PRs are read', () => {
    // Nothing bounds how many linked PRs one window shows, so the count is far
    // above the few hundred entries the stores hold elsewhere.
    const links = Array.from({ length: 1000 }, (_, index) => linkedPull(index + 1));
    useTrackedItemsStore.getState().apply(getRuntimeKey(), links.map((link) => pushedPull(link.item.number, 'open', 1)));
    const first = links.map(readPull);
    expect(first.every((summary) => summary?.visualState === 'open')).toBe(true);
    // A selector over these rows runs again on every store notification; a new
    // object for an unchanged PR re-renders its row until React throws #185.
    const second = links.map(readPull);
    expect(second.every((summary, index) => summary === first[index])).toBe(true);
  });

  test('a linked PR\'s summary changes only when the server reports different content for it, and other PRs\' summaries stay', () => {
    const merging = linkedPull(1);
    const other = linkedPull(2);
    useTrackedItemsStore.getState().apply(getRuntimeKey(), [pushedPull(1, 'open', 1), pushedPull(2, 'open', 1)]);
    const open = readPull(merging);
    expect(open?.visualState).toBe('open');
    const otherBefore = readPull(other);

    // The same answer again changes nothing, so no subscriber is notified.
    const records = useTrackedItemsStore.getState().records;
    useTrackedItemsStore.getState().apply(getRuntimeKey(), [pushedPull(1, 'open', 1)]);
    expect(useTrackedItemsStore.getState().records).toBe(records);

    // A later poll that finds nothing new records when it looked, and the row
    // keeps its summary object.
    useTrackedItemsStore.getState().apply(getRuntimeKey(), [pushedPull(1, 'open', 2)]);
    expect(useTrackedItemsStore.getState().records[`${getRuntimeKey()}|${trackedItemKey(merging.item)}`]?.fetchedAt).toBe(2);
    expect(readPull(merging)).toBe(open);

    useTrackedItemsStore.getState().apply(getRuntimeKey(), [pushedPull(1, 'merged', 3)]);
    const merged = readPull(merging);
    expect(merged).toMatchObject({
      provider: 'github',
      number: 1,
      visualState: 'merged',
      prState: 'merged',
      title: 'PR 1',
      url: 'https://github.com/acme/app/pull/1',
      repo: { owner: 'acme', repo: 'app' },
    });
    expect(readPull(merging)).toBe(merged);
    expect(readPull(other)).toBe(otherBefore);
  });

  test('refuses a record whose key does not name its item, or whose state does not fit its kind', () => {
    expect(trackedItemRecordSchema.parse({ key: 'github|pull|other/repo#1', item, state: null, fetchedAt: 1 })).toBeNull();
    expect(trackedItemRecordSchema.parse({ key: trackedItemKey(item), item, state: { identifier: 'OPE-1' }, fetchedAt: 1 })).toBeNull();
    expect(trackedItemRecordSchema.parse({ key: trackedItemKey(item), item, state: null, fetchedAt: 1 })).toMatchObject({ record: { type: 'pull', state: null } });
  });
});

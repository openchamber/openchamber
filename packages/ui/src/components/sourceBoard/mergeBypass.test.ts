import { describe, expect, test } from 'bun:test';

import { formatTemplate } from '@/lib/i18n/format';
import { sourceBoardI18n } from '@/lib/i18n/messages/source-board.i18n';
import type { MergeBypass } from '@/lib/source-control/types';
import { mergeBypassMessage, offeredMergeBypass } from './mergeBypass';

const pull = { state: 'open' as const, draft: false, headSha: 'abc' };
const bypass: MergeBypass = { headSha: 'abc', holds: [{ kind: 'review' }] };
const live = { state: 'open', draft: false, headSha: 'abc', mergeable: true, mergeableState: 'blocked' };

describe('offering a merge past the rules', () => {
  test('follows the read, and hides without one', () => {
    expect(offeredMergeBypass(pull, bypass, null)).toBe(bypass);
    expect(offeredMergeBypass(pull, bypass, live)).toBe(bypass);
    expect(offeredMergeBypass(pull, undefined, live)).toBeNull();
  });

  test('hides once the pull request moved, conflicts, drafts, closes or joined the queue', () => {
    expect(offeredMergeBypass({ ...pull, headSha: 'new' }, bypass, null)).toBeNull();
    expect(offeredMergeBypass({ ...pull, draft: true }, bypass, null)).toBeNull();
    for (const change of [{ headSha: 'new' }, { mergeable: false }, { mergeableState: 'dirty' }, { draft: true }, { state: 'closed' }, { isInMergeQueue: true }]) {
      expect(offeredMergeBypass(pull, bypass, { ...live, ...change })).toBeNull();
    }
  });

  test('hides once a normal merge does the same, unless a queue still takes it', () => {
    const queued: MergeBypass = { headSha: 'abc', holds: [{ kind: 'queue' }] };
    expect(offeredMergeBypass(pull, bypass, { ...live, mergeableState: 'clean' })).toBeNull();
    expect(offeredMergeBypass(pull, queued, { ...live, mergeableState: 'clean' })).toBe(queued);
  });
});

test('the confirmation lists what is skipped and shortens a long list of checks', () => {
  const english: Record<string, string> = sourceBoardI18n.en;
  const message = mergeBypassMessage((key, params) => formatTemplate(english[key] ?? key, params), {
    title: 'Login flow', base: 'main', holds: [{ kind: 'review' }, { kind: 'checks', names: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }, { kind: 'queue' }],
  });
  expect(message.split('\n')).toEqual([
    '“Login flow” will go into main despite this:',
    '• A required approval is missing.',
    '• Required checks have not passed: a, b, c, d, e and 2 more.',
    '• main takes merges through the merge queue.',
  ]);
});

import { describe, expect, test } from 'bun:test';

import { selectionQuickRepliesSchema } from '@/lib/selectionQuickReplies';

describe('selection quick replies', () => {
  test('keeps known icons, drops malformed entries and stops at five', () => {
    expect(selectionQuickRepliesSchema.parse([
      { icon: 'check', prompt: 'Use this version' },
      { icon: 'unknown', prompt: 'dropped' },
      { icon: 'bug', prompt: 7 },
      'thumb-up',
      { icon: 'fire', prompt: 'a' },
      { icon: 'search', prompt: 'b' },
      { icon: 'sparkling', prompt: 'c' },
      { icon: 'question-mark', prompt: 'd' },
      { icon: 'bug', prompt: 'over the cap' },
    ])).toEqual([
      { icon: 'check', prompt: 'Use this version' },
      { icon: 'fire', prompt: 'a' },
      { icon: 'search', prompt: 'b' },
      { icon: 'sparkling', prompt: 'c' },
      { icon: 'question-mark', prompt: 'd' },
    ]);
  });
});

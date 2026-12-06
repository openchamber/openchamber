import { describe, expect, test } from 'bun:test';

import { DEFAULT_SELECTION_QUICK_REPLIES, selectionQuickRepliesFromApprovalText, selectionQuickRepliesSchema } from '@/lib/selectionQuickReplies';

describe('selection quick replies', () => {
  test('ships three defaults: acknowledgement, a follow-up question and a hand-off', () => {
    expect(DEFAULT_SELECTION_QUICK_REPLIES.map((reply) => reply.prompt)).toEqual(['Sounds good', 'Explain more', 'Done']);
    expect(DEFAULT_SELECTION_QUICK_REPLIES[2]).toEqual({ icon: 'check', prompt: 'Done' });
  });

  test('keeps known icons, drops malformed entries and stops at five', () => {
    expect(selectionQuickRepliesSchema.parse([
      { icon: 'check', prompt: 'Done' },
      { icon: 'unknown', prompt: 'dropped' },
      { icon: 'bug', prompt: 7 },
      'thumb-up',
      { icon: 'fire', prompt: 'a' },
      { icon: 'search', prompt: 'b' },
      { icon: 'sparkling', prompt: 'c' },
      { icon: 'question-mark', prompt: 'd' },
      { icon: 'bug', prompt: 'over the cap' },
    ])).toEqual([
      { icon: 'check', prompt: 'Done' },
      { icon: 'fire', prompt: 'a' },
      { icon: 'search', prompt: 'b' },
      { icon: 'sparkling', prompt: 'c' },
      { icon: 'question-mark', prompt: 'd' },
    ]);
  });

  test('migrating the old approval text keeps the other two defaults', () => {
    expect(selectionQuickRepliesFromApprovalText('Keep this')).toEqual([
      { icon: 'thumb-up', prompt: 'Keep this' },
      { icon: 'question-mark', prompt: 'Explain more' },
      { icon: 'check', prompt: 'Done' },
    ]);
  });
});

import { describe, expect, test } from 'bun:test';
import { countShownQuickMessages, quickMessagesForProject, quickMessagesSchema, shortenMiddle } from './quickMessages';

describe('quick messages', () => {
  test('keeps valid entries and drops broken or repeated ones', () => {
    const kept = { id: 'a', name: 'Run tests', text: 'Run the tests.\nFix what fails.' };
    expect(quickMessagesSchema.parse([
      kept,
      { ...kept, name: 'Again' },
      { id: 'b', name: ' ', text: 'x' },
      { id: 'c', name: 'Empty', text: ' \n' },
      7,
      { id: 'd', name: 'Mine', text: 'x', projectId: 'p' },
    ])).toEqual([kept, { id: 'd', name: 'Mine', text: 'x', projectId: 'p' }]);
  });

  test('shows messages for every project and for the current one', () => {
    const all = { id: 'a', name: 'A', text: 'a' };
    const mine = { id: 'b', name: 'B', text: 'b', projectId: 'p' };
    expect(quickMessagesForProject([all, mine], 'p')).toEqual([all, mine]);
    expect(quickMessagesForProject([all, mine], null)).toEqual([all]);
  });

  test('leaves room for the rest of the messages in one line', () => {
    expect(countShownQuickMessages(4, 820)).toBe(4);
    expect(countShownQuickMessages(14, 820)).toBe(6);
    expect(countShownQuickMessages(14, 358)).toBe(2);
    expect(countShownQuickMessages(3, 100)).toBe(1);
    expect(countShownQuickMessages(0, 820)).toBe(0);
  });

  test('shortens a long name in its middle', () => {
    const within = (length: number) => (candidate: string) => Array.from(candidate).length <= length;
    expect(shortenMiddle('Commit', within(10))).toBe('Commit');
    const short = shortenMiddle('Commit, merge the current branch and deploy', within(15));
    expect(short.startsWith('Commit')).toBe(true);
    expect(short.endsWith('deploy')).toBe(true);
    expect(short).toContain('…');
  });
});

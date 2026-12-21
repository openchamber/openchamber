import { describe, expect, it } from 'vitest';

import { prepareNotificationLastMessage, truncateNotificationText } from './message.js';

describe('notification message helpers', () => {
  it('truncates oversized notification text', () => {
    expect(truncateNotificationText('abcdef', 3)).toBe('abc...');
  });

  it('ignores retired summarization settings and truncates original message', async () => {
    const result = await prepareNotificationLastMessage({
      message: '0123456789',
      settings: {
        summarizeLastMessage: true,
        summaryThreshold: 5,
        summaryLength: 3,
        maxLastMessageLength: 4,
      },
    });

    expect(result).toBe('0123...');
  });

  it('normalizes markdown message to plain text', async () => {
    const result = await prepareNotificationLastMessage({
      message: "**Committed.**\n\n- Commit: `85924b9d`\n- Message: `fix desktop notifications`",
      settings: {
        maxLastMessageLength: 200,
      },
    });

    expect(result).toBe('Committed. Commit: 85924b9d Message: fix desktop notifications');
  });

  it('keeps underscores and stars inside words and math', async () => {
    const result = await prepareNotificationLastMessage({
      message: 'Renamed `user_id` to session_id, kept 2 * 3 * 4, and _really_ fixed *it*.',
      settings: {},
    });

    expect(result).toBe('Renamed user_id to session_id, kept 2 * 3 * 4, and really fixed it.');
  });

  // See issue #7651: `**/*.ts` arrived as `*/.ts`, and prose after a long code block must survive the cut.
  it('keeps globs, drops fenced code and cuts only the plain text', async () => {
    const code = 'value_x = load_config(user_id)\n'.repeat(200);
    const result = await prepareNotificationLastMessage({
      message: `Changed the glob to **/*.ts and renamed snake_case_name.\r\n\r\n\`\`\`py\r\n${code}\`\`\`\r\n\r\nAll **tests** pass now.`,
      settings: {},
    });

    expect(result).toBe('Changed the glob to **/*.ts and renamed snake_case_name. All tests pass now.');
  });

  it('never lets the length setting grow a body past 1,000 characters', async () => {
    const result = await prepareNotificationLastMessage({ message: 'word '.repeat(2000), settings: { maxLastMessageLength: 5000 } });

    expect(result).toHaveLength(1003);
  });
});

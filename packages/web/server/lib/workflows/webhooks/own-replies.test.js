import { describe, expect, it } from 'vitest';

import { createOwnReplies, GITHUB_REPLY_MARKER } from './own-replies.js';

describe('own replies', () => {
  it('marks a GitHub reply and recognizes it, also by its url; a person\'s comment is not one', async () => {
    const own = createOwnReplies();
    const sent = [];
    const post = own.wrap(async (_target, text) => { sent.push(text); return { url: 'https://github.com/o/r/issues/1#issuecomment-9' }; });
    await post({ provider: 'github', host: 'github.com', owner: 'o', repo: 'r', number: 1 }, 'The answer');
    expect(sent).toEqual([`The answer\n\n${GITHUB_REPLY_MARKER}`]);
    expect(own.isOwnReply('github', { action: 'created', comment: { body: sent[0] } })).toBe(true);
    expect(own.isOwnReply('github', { action: 'edited', comment: { body: 'edited away', html_url: 'https://github.com/o/r/issues/1#issuecomment-9' } })).toBe(true);
    expect(own.isOwnReply('github', { action: 'created', comment: { body: '/ask why?', html_url: 'https://github.com/o/r/issues/1#issuecomment-10' } })).toBe(false);
    expect(own.isOwnReply('github', { action: 'opened', issue: { number: 1 } })).toBe(false);
  });

  it('remembers a Linear reply by url for an hour, without changing its text', async () => {
    let now = 1_000;
    const own = createOwnReplies({ now: () => now });
    const sent = [];
    const post = own.wrap(async (_target, text) => { sent.push(text); return { url: 'https://linear.app/x/issue/A-1#comment-1' }; });
    await post({ provider: 'linear', workspaceId: 'w', issueId: 'i' }, 'The answer');
    expect(sent).toEqual(['The answer']);
    expect(own.isOwnReply('linear', { type: 'Comment', url: 'https://linear.app/x/issue/A-1#comment-1', data: {} })).toBe(true);
    expect(own.isOwnReply('linear', { type: 'Comment', url: 'https://linear.app/x/issue/A-1#comment-2', data: {} })).toBe(false);
    expect(own.isOwnReply('gitlab', { type: 'Comment', url: 'https://linear.app/x/issue/A-1#comment-1' })).toBe(false);
    now += 61 * 60_000;
    expect(own.isOwnReply('linear', { type: 'Comment', url: 'https://linear.app/x/issue/A-1#comment-1', data: {} })).toBe(false);
  });
});

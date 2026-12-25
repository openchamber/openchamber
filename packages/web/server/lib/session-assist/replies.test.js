import { describe, expect, it } from 'vitest';
import { readReplies } from './replies.js';

const ASK = 'Fixed the menu. **On to the release:** ship it today or wait for review?';

describe('readReplies', () => {
  it('keeps a quote the model copied without its emphasis marks', () => {
    const quote = 'On to the release: ship it today or wait for review?';
    expect(readReplies({ quote, replies: ['Ship it today.', 'Wait for review.'] }, ASK))
      .toEqual({ quote, asked: true, replies: ['Ship it today.', 'Wait for review.'] });
  });

  it('keeps the replies but marks nothing when the quote is not in the answer', () => {
    expect(readReplies({ quote: 'Shall I ship it?', replies: ['Ship it.'] }, ASK)).toEqual({ quote: '', asked: true, replies: ['Ship it.'] });
  });

  it('offers nothing for a question inside a fenced draft, closed or cut off', () => {
    for (const end of ['\n```\nSend it as is.', '']) {
      expect(readReplies({ quote: 'Which version are you on?', replies: ['Ask them.'] }, `Here is the reply:\n\n\`\`\`text\nWhich version are you on?${end}`))
        .toEqual({ quote: '', asked: false, replies: [] });
    }
  });

  it('never offers a reply that would run a command or be sent cut short', () => {
    const quote = 'ship it today or wait for review?';
    expect(readReplies({ quote, replies: ['/compact', 'x'.repeat(501), ' Ship\n it. ', 'Ship it.', '', 7] }, ASK).replies).toEqual(['Ship it.']);
  });

  it('offers one way on when nothing was asked, and three at most otherwise', () => {
    const replies = ['a', 'b', 'c', 'd'];
    expect(readReplies({ quote: '', replies }, ASK).replies).toEqual(['a']);
    expect(readReplies({ quote: 'wait for review?', replies }, ASK).replies).toEqual(['a', 'b', 'c']);
  });

  it('reads malformed output as nothing', () => {
    expect(readReplies(null, ASK)).toEqual({ quote: '', asked: false, replies: [] });
    expect(readReplies({ quote: 1, replies: 'Ship it.' }, ASK)).toEqual({ quote: '', asked: false, replies: [] });
  });
});

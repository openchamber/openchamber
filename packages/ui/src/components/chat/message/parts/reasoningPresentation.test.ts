import { expect, test } from 'bun:test';

import { createReasoningTextReader, getReasoningText } from './reasoningPresentation';

test('the reasoning reader matches a full read at every step of a growing text, and after a rewrite', () => {
    const full = '> Thinking about it\n\n>  first line  \n​\nsecond **line**\n> \n\n  third\nlast partial';
    const read = createReasoningTextReader();
    for (let length = 0; length <= full.length; length += 1) {
        const part = { text: full.slice(0, length) };
        expect(read(part)).toBe(getReasoningText(part));
    }
    const rewritten = { text: 'Another start\n> and more' };
    expect(read(rewritten)).toBe(getReasoningText(rewritten));
    expect(read({ content: '​\n  \n' })).toBe('');
});

import { describe, expect, test } from 'bun:test';

import type { Message, Part } from '@/lib/opencode/model';

import { isHiddenUserMessage } from './hiddenUserMessage';

const user = (id: string): Message => ({ id, sessionID: 's', role: 'user', time: { created: 1 } });
const text = (messageID: string, value: string): Part => ({ id: `${messageID}-text`, sessionID: 's', messageID, type: 'text', text: value });
const prompted = (id: string): Message => ({
    ...user(id), metadata: { openchamber: { promptedBy: { sessionID: 'parent', title: 'Parent session' } } },
});

describe('isHiddenUserMessage', () => {
    test('hides a prompt whose only text is empty or whitespace', () => {
        expect(isHiddenUserMessage({ info: user('a'), parts: [] })).toBe(true);
        expect(isHiddenUserMessage({ info: user('b'), parts: [text('b', '')] })).toBe(true);
        expect(isHiddenUserMessage({ info: user('c'), parts: [text('c', ' \t\n')] })).toBe(true);
    });

    test('keeps a prompt with text, a file, or a prompt origin', () => {
        expect(isHiddenUserMessage({ info: user('d'), parts: [text('d', 'hello')] })).toBe(false);
        const file: Part = { id: 'f', sessionID: 's', messageID: 'e', type: 'file', mime: 'image/png', url: 'data:image/png;base64,AA==', filename: 'a.png' };
        expect(isHiddenUserMessage({ info: user('e'), parts: [text('e', ''), file] })).toBe(false);
        expect(isHiddenUserMessage({ info: prompted('g'), parts: [text('g', '  ')] })).toBe(false);
    });
});

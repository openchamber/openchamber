import { describe, expect, test } from 'bun:test';
import type { FilePart, Message, Part, SyntheticMessage, TextPart, UserMessage } from '@/lib/opencode/model';
import { CONTEXT_METADATA_KEY } from '@/lib/messages/contextParts';

import { getFullText, getMessagePreview, getPromptPreviewText } from './messagePreview';
import { buildPromptPreviewsByTurnId, foldPromptEntries } from './promptPreviews';
import type { ChatMessageEntry } from './turns/types';

const SESSION = 'ses_1';

const t = (key: string): string =>
    key === 'chat.message.context.chatQuote' ? 'Quoted from an earlier message' : key;

const entry = (info: Message, parts: Part[] = []): ChatMessageEntry => ({ info, parts });

const textPart = (messageID: string, text: string): TextPart => ({
    id: `${messageID}-p`,
    sessionID: SESSION,
    messageID,
    type: 'text',
    text,
});

const userMessage = (id: string, text: string): ChatMessageEntry => {
    const info: UserMessage = { id, sessionID: SESSION, role: 'user', time: { created: 1 } };
    return entry(info, [textPart(id, text)]);
};

const chatQuoteMessage = (id: string, quote: string, comment = ''): ChatMessageEntry => {
    const info: SyntheticMessage = {
        id,
        sessionID: SESSION,
        role: 'synthetic',
        time: { created: 1 },
        text: `Comment on a fragment of an earlier message:\n> ${quote}`,
        metadata: { [CONTEXT_METADATA_KEY]: { kind: 'chat-quote', quote, text: comment } },
    };
    return entry(info);
};

const pluginMessage = (id: string): ChatMessageEntry => {
    const info: SyntheticMessage = {
        id,
        sessionID: SESSION,
        role: 'synthetic',
        time: { created: 1 },
        text: 'Continue from where you left off.',
    };
    return entry(info);
};

describe('promptPreviews', () => {
    test('labels a quote-only prompt from its folded context', () => {
        const previews = buildPromptPreviewsByTurnId([
            chatQuoteMessage('msg_0', 'the anchored scroll bit'),
            userMessage('msg_1', ''),
        ]);

        expect(previews.has('msg_1')).toBe(true);
        expect(getMessagePreview(previews.get('msg_1')!, 160, t))
            .toBe('Quoted from an earlier message: the anchored scroll bit');
    });

    test('prefers the typed text when a prompt has both text and a quote', () => {
        const previews = buildPromptPreviewsByTurnId([
            chatQuoteMessage('msg_0', 'quoted bit'),
            userMessage('msg_1', 'please explain'),
        ]);

        expect(getMessagePreview(previews.get('msg_1')!, 160, t)).toBe('please explain');
    });

    test('joins several quotes in send order', () => {
        const previews = buildPromptPreviewsByTurnId([
            chatQuoteMessage('msg_0', 'first quote'),
            chatQuoteMessage('msg_1', 'second quote'),
            userMessage('msg_2', ''),
        ]);

        expect(getPromptPreviewText(previews.get('msg_2')!, t))
            .toBe('Quoted from an earlier message: first quote · Quoted from an earlier message: second quote');
    });

    test('leaves a machine-only injection out of the previews', () => {
        const previews = buildPromptPreviewsByTurnId([
            pluginMessage('msg_0'),
            userMessage('msg_1', ''),
        ]);

        expect(previews.size).toBe(0);
    });

    test('keeps a prompt that is only an attachment', () => {
        const attachment: FilePart = {
            id: 'msg_1-f',
            sessionID: SESSION,
            messageID: 'msg_1',
            type: 'file',
            mime: 'text/plain',
            filename: 'notes.txt',
            url: 'file:///notes.txt',
        };
        const info: UserMessage = { id: 'msg_1', sessionID: SESSION, role: 'user', time: { created: 1 } };

        expect(buildPromptPreviewsByTurnId([entry(info, [attachment])]).has('msg_1')).toBe(true);
    });

    test('lists only prompts the user wrote, not reports another session sent', () => {
        const fromSession = (id: string, text: string): ChatMessageEntry => {
            const message = userMessage(id, text);
            // SAFETY: the user message keeps its shape; metadata is what the server adds to a session.send delivery and UserMessage does not declare it.
            return { ...message, info: { ...message.info, metadata: { openchamber: { promptedBy: { sessionID: 'ses_other', title: 'Linux patch' } } } } as UserMessage };
        };
        const messages = [
            fromSession('msg_0', 'Fix the modal engine'),
            userMessage('msg_1', 'first own prompt'),
            fromSession('msg_2', 'Landed: Linux modal engine-only patch on main'),
            userMessage('msg_3', 'second own prompt'),
        ];

        expect([...buildPromptPreviewsByTurnId(messages, false).keys()]).toEqual(['msg_0', 'msg_1', 'msg_3']);
        expect([...buildPromptPreviewsByTurnId(messages, true).keys()]).toEqual(['msg_0', 'msg_1', 'msg_2', 'msg_3']);
    });

    test('folds the quote onto the entry the timeline reads', () => {
        const entries = foldPromptEntries([
            chatQuoteMessage('msg_0', 'the anchored scroll bit'),
            userMessage('msg_1', ''),
        ]);

        expect(entries.map((message) => message.info.id)).toEqual(['msg_1']);
        expect(getFullText(entries[0]!.parts)).toContain('the anchored scroll bit');
    });
});

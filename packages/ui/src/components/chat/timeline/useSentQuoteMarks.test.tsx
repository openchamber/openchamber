import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';

import { ChatQuoteHighlightContext, type ChatQuoteHighlightApi, type ChatQuoteMark } from '@/components/chat/hooks/chatQuoteHighlightStore';
import { attachSyntheticContext } from '@/components/chat/lib/attachSyntheticContext';
import type { ChatMessageEntry, TurnRecord } from '@/components/chat/lib/turns/types';
import { CONTEXT_METADATA_KEY } from '@/lib/messages/contextParts';
import type { Part, SyntheticMessage, UserMessage } from '@/lib/opencode/model';

import { ChatColumnSessionContext } from '../chatColumnSession';
import type { RenderEntry } from './types';
import { useSentQuoteMarks } from './useSentQuoteMarks';

const quoteMetadata = (comment: string) => ({
    [CONTEXT_METADATA_KEY]: {
        kind: 'chat-quote', messageId: 'source', quote: 'Quoted text', text: comment,
        anchor: { text: 'Quoted text', prefix: '', suffix: '', start: 0 },
    },
});

const quotePart = (id: string, comment: string): Part => ({
    id, sessionID: 'ses', messageID: 'owner', type: 'text', text: 'Context body', metadata: quoteMetadata(comment),
});

const prompt = (id: string, parts: Part[]): ChatMessageEntry => ({
    info: { id, sessionID: 'ses', role: 'user', time: { created: 2 } } satisfies UserMessage,
    parts,
});

const contextRecord = (id: string, comment: string): ChatMessageEntry => ({
    info: {
        id, sessionID: 'ses', role: 'synthetic', time: { created: 1 }, text: 'Context body', metadata: quoteMetadata(comment),
    } satisfies SyntheticMessage,
    parts: [],
});

const turnOf = (userMessage: ChatMessageEntry): RenderEntry => {
    const turn: TurnRecord = {
        turnId: userMessage.info.id, userMessageId: userMessage.info.id, userMessage,
        messages: [], assistantMessageIds: [], assistantMessages: [], activityParts: [], summary: {},
        hasTools: false, hasReasoning: false, stream: { isStreaming: false, isRetrying: false },
    };
    return { kind: 'turn', key: `turn:${turn.turnId}`, turn, isLastTurn: false };
};

const NONE: RenderEntry[] = [];

describe('sent quote marks', () => {
    let dom: Window;
    let restoreGlobals: () => void;
    let root: Root;
    let published: Array<readonly ChatQuoteMark[]>;
    let api: ChatQuoteHighlightApi;

    beforeEach(() => {
        dom = new Window({ url: 'https://app.test' });
        const globals = { window: dom, document: dom.document, navigator: dom.navigator, IS_REACT_ACT_ENVIRONMENT: true };
        const previous = Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
        for (const [name, value] of Object.entries(globals)) {
            Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
        }
        restoreGlobals = () => {
            for (const [name, descriptor] of previous) {
                if (descriptor) Object.defineProperty(globalThis, name, descriptor);
                else Reflect.deleteProperty(globalThis, name);
            }
        };
        const host = document.createElement('div');
        document.body.append(host);
        root = createRoot(host);
        published = [];
        api = {
            publishMarks: (_publisher, marks) => { published.push(marks); },
            focusMark: () => undefined,
            reveal: () => undefined,
        };
    });

    afterEach(async () => {
        await act(async () => { root.unmount(); });
        dom.close();
        restoreGlobals();
    });

    function List({ history, waiting, live, sessionId }: { history: RenderEntry[]; waiting: RenderEntry[]; live?: RenderEntry; sessionId: string }) {
        useSentQuoteMarks(sessionId, history, waiting, live);
        return null;
    }

    const render = async (history: RenderEntry[], { live, waiting = NONE, sessionId = 'ses' }: {
        live?: RenderEntry; waiting?: RenderEntry[]; sessionId?: string;
    } = {}) => {
        await act(async () => {
            root.render(
                <ChatColumnSessionContext.Provider value={{ sessionId: 'ses', directory: '/repo' }}>
                    <ChatQuoteHighlightContext.Provider value={api}>
                        <List history={history} waiting={waiting} live={live} sessionId={sessionId} />
                    </ChatQuoteHighlightContext.Provider>
                </ChatColumnSessionContext.Provider>,
            );
        });
    };

    const last = () => published.at(-1)?.map(({ id, ownerMessageId, messageId, comment, number, readOnly }) => (
        { id, ownerMessageId, messageId, comment, number, readOnly }
    ));

    const sent = (owner: string, part: string, comment: string) => ({
        id: `sent:${owner}:${part}`, ownerMessageId: owner, messageId: 'source', comment, number: undefined, readOnly: true,
    });

    test('marks the quotes of past, current and waiting prompts, and clears them with the list', async () => {
        await render([turnOf(prompt('one', [quotePart('a', 'First')]))], {
            live: turnOf(prompt('two', [quotePart('b', 'Second')])),
            waiting: [turnOf(prompt('three', [quotePart('c', 'Third')]))],
        });
        expect(last()).toEqual([sent('one', 'a', 'First'), sent('two', 'b', 'Second'), sent('three', 'c', 'Third')]);

        await act(async () => { root.render(null); });
        expect(last()).toEqual([]);
    });

    test('marks the quotes a normal send stores in records of their own', async () => {
        const [owner] = attachSyntheticContext([
            contextRecord('ctx-1', 'One'), contextRecord('ctx-2', 'Two'), prompt('owner', [quotePart('inline', 'Three')]),
        ]);
        await render([turnOf(owner)]);
        expect(last()?.map(({ ownerMessageId, comment }) => ({ ownerMessageId, comment }))).toEqual([
            { ownerMessageId: 'owner', comment: 'One' },
            { ownerMessageId: 'owner', comment: 'Two' },
            { ownerMessageId: 'owner', comment: 'Three' },
        ]);
    });

    test('a streaming reply neither reads the prompts again nor publishes', async () => {
        let reads = 0;
        const counted = (id: string, parts: Part[]): ChatMessageEntry => ({
            ...prompt(id, []),
            get parts() { reads += 1; return parts; },
        });
        const history = Array.from({ length: 50 }, (_, index) => turnOf(counted(`past-${index}`, [quotePart(`p${index}`, 'Note')])));
        const asked = counted('asked', [quotePart('live', 'Live note')]);
        await render(history, { live: turnOf(asked) });
        expect(published).toHaveLength(1);
        reads = 0;

        for (let flush = 0; flush < 20; flush += 1) await render(history, { live: turnOf(asked) });
        expect(reads).toBe(0);
        expect(published).toHaveLength(1);
    });

    test('a list of another session keeps its quotes out of the column', async () => {
        await render([turnOf(prompt('one', [quotePart('a', 'First')]))], { sessionId: 'side-question' });
        expect(published).toEqual([]);
    });
});

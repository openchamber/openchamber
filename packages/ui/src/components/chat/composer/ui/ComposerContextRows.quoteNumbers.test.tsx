import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';

import { ChatQuoteHighlightContext, type ChatQuoteHighlightApi, type ChatQuoteMark } from '@/components/chat/hooks/chatQuoteHighlightStore';
import { I18nProvider } from '@/lib/i18n';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { ChildStoreManager } from '@/sync/child-store';
import { SessionMessageLoader } from '@/sync/session-message-loader';
import { SyncRuntimeContext } from '@/sync/sync-runtime-context';
import { useInlineCommentDraftStore, type InlineCommentDraftTarget } from '@/stores/useInlineCommentDraftStore';

import { ComposerContextRows } from './ComposerContextRows';

describe('composer context rows quote numbering', () => {
    let dom: Window;
    let restoreGlobals: () => void;
    let root: Root;
    let host: HTMLElement;
    let published: Map<string, ChatQuoteMark[]>;
    let highlightApi: ChatQuoteHighlightApi;
    const target: InlineCommentDraftTarget = { directory: '/repo', sessionKey: 'ses_quote' };

    beforeEach(() => {
        dom = new Window({ url: 'https://app.test' });
        const globals = {
            window: dom,
            document: dom.document,
            navigator: dom.navigator,
            localStorage: dom.localStorage,
            sessionStorage: dom.sessionStorage,
            HTMLElement: dom.HTMLElement,
            Element: dom.Element,
            Node: dom.Node,
            Event: dom.Event,
            KeyboardEvent: dom.KeyboardEvent,
            MouseEvent: dom.MouseEvent,
            PointerEvent: dom.PointerEvent,
            MutationObserver: dom.MutationObserver,
            ResizeObserver: dom.ResizeObserver,
            getComputedStyle: dom.getComputedStyle.bind(dom),
            requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
            cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
            IS_REACT_ACT_ENVIRONMENT: true,
        };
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
        useInlineCommentDraftStore.setState({ drafts: {} });
        published = new Map();
        highlightApi = {
            publishMarks: (publisher, marks) => {
                if (marks.length === 0) published.delete(publisher);
                else published.set(publisher, marks);
            },
            focusMark: () => undefined,
            reveal: () => undefined,
        };
        host = document.createElement('div');
        document.body.append(host);
        root = createRoot(host);
    });

    afterEach(async () => {
        await act(async () => { root.unmount(); });
        useInlineCommentDraftStore.setState({ drafts: {} });
        dom.close();
        restoreGlobals();
    });

    const renderRows = async (isMobile = false) => {
        const childStores = new ChildStoreManager();
        const sdk = OpenCode.make({
            baseUrl: 'http://localhost',
            fetch: async () => new Response('[]', { headers: { 'content-type': 'application/json' } }),
        });
        const messageLoader = new SessionMessageLoader(childStores, {
            sdk: { getSessionMessages: async () => ({ items: [], cursor: {} }) },
            runtimeKey: getRuntimeKey(),
        });
        const runtime = {
            childStores,
            messageLoader,
            runtimeKey: getRuntimeKey(),
            sdk,
            currentDirectory: { get: () => target.directory, subscribe: () => () => {} },
        };
        await act(async () => {
            root.render(
                <SyncRuntimeContext.Provider value={runtime}>
                    <I18nProvider>
                        <ChatQuoteHighlightContext.Provider value={highlightApi}>
                            <ComposerContextRows
                                draftTarget={target}
                                isMobile={isMobile}
                                onOpenAttachment={() => undefined}
                                surfaceActive
                            />
                        </ChatQuoteHighlightContext.Provider>
                    </I18nProvider>
                </SyncRuntimeContext.Provider>,
            );
        });
    };

    test('shows counted draft capsules only on chat-quote rows, keeps them open, and publishes numbered draft marks', async () => {
        const store = useInlineCommentDraftStore.getState();
        const firstId = store.addDraft(target, {
            source: 'chat-quote', fileLabel: 'source-message', startLine: 0, endLine: 0,
            code: 'First quote', language: '', text: 'First note',
            anchor: { text: 'First quote', prefix: '', suffix: '', start: 0 },
        });
        store.addDraft(target, {
            source: 'diff', fileLabel: 'src/app.ts', startLine: 1, endLine: 1, side: 'modified',
            code: 'const x = 1', language: 'typescript', text: 'Code note',
        });
        const secondId = store.addDraft(target, {
            source: 'chat-quote', fileLabel: 'source-message', startLine: 0, endLine: 0,
            code: 'Second quote', language: '', text: 'Second note',
            anchor: { text: 'Second quote', prefix: '', suffix: '', start: 0 },
        });
        expect(firstId).not.toBeNull();
        expect(secondId).not.toBeNull();

        await renderRows();

        const rows = [...host.querySelectorAll<HTMLElement>('[role="button"][aria-expanded="false"]')];
        expect(rows).toHaveLength(3);
        expect(rows[0]?.firstElementChild?.getAttribute('data-chat-quote-number')).toBe('1');
        expect(rows[0]?.querySelector('[data-chat-quote-number="1"]')?.textContent).toBe('1');
        expect(rows[1]?.querySelector('[data-chat-quote-number]')).toBeNull();
        expect(rows[2]?.querySelector('[data-chat-quote-number="2"]')?.textContent).toBe('2');
        expect(rows[0]?.querySelector('[data-chat-quote-number="1"]')?.className).toContain('bg-[var(--primary-base)]');
        expect(rows[0]?.querySelector('[data-chat-quote-number="1"]')?.className).not.toContain('bg-foreground/10');

        const marks = [...published.values()].flat();
        expect(marks.map(({ id, messageId, number, readOnly, comment }) => ({ id, messageId, number, readOnly, comment }))).toEqual([
            { id: firstId, messageId: 'source-message', number: 1, readOnly: false, comment: 'First note' },
            { id: secondId, messageId: 'source-message', number: 2, readOnly: false, comment: 'Second note' },
        ]);
        expect(marks[0]?.updateComment).toBeInstanceOf(Function);
        expect(marks[0]?.remove).toBeInstanceOf(Function);
        expect(marks[0]?.ownerMessageId).toBeUndefined();

        await act(async () => { rows[0]?.click(); });
        expect(host.querySelector('[data-chat-quote-number="1"]')?.textContent).toBe('1');
        expect(host.querySelectorAll('[data-chat-quote-number]')).toHaveLength(2);
    });

    test('a quote without its message takes no number, so the next one still matches its place in the reply', async () => {
        const store = useInlineCommentDraftStore.getState();
        store.addDraft(target, {
            source: 'chat-quote', fileLabel: '', startLine: 0, endLine: 0, code: 'Loose quote', language: '', text: 'Loose note',
        });
        const anchoredId = store.addDraft(target, {
            source: 'chat-quote', fileLabel: 'source-message', startLine: 0, endLine: 0,
            code: 'Placed quote', language: '', text: 'Placed note',
            anchor: { text: 'Placed quote', prefix: '', suffix: '', start: 0 },
        });
        await renderRows(true);

        const rows = [...host.querySelectorAll<HTMLElement>('[role="button"]')].filter((row) => /Loose|Placed/.test(row.textContent ?? ''));
        expect(rows).toHaveLength(2);
        expect(rows[0].textContent).toContain('Loose note');
        expect(rows[0].querySelector('[data-chat-quote-number]')).toBeNull();
        expect(rows[0].querySelector(':scope > svg')).not.toBeNull();
        expect(rows[1].querySelector(':scope > svg')).toBeNull();
        expect(rows[1].querySelector('[data-chat-quote-number]')?.textContent).toBe('1');
        expect([...published.values()].flat().map(({ id, number }) => ({ id, number }))).toEqual([{ id: anchoredId, number: 1 }]);
    });
});

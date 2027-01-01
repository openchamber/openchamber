import React, { act } from 'react';
import { EditorView } from '@codemirror/view';
import { afterEach, beforeEach, describe, expect, setSystemTime, spyOn, test } from 'bun:test';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';

import { ChatQuoteHighlightContext, type ChatQuoteHighlightApi, type ChatQuoteMark } from '@/components/chat/hooks/chatQuoteHighlightStore';
import { saveCommentEditsForSend } from '@/components/comments/openCommentEdits';
import { toast } from '@/components/ui';
import { useInputStore } from '@/sync/input-store';
import { I18nProvider } from '@/lib/i18n';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { ChildStoreManager } from '@/sync/child-store';
import { SessionMessageLoader } from '@/sync/session-message-loader';
import { SyncRuntimeContext } from '@/sync/sync-runtime-context';
import { useInlineCommentDraftStore, type InlineCommentDraftTarget } from '@/stores/useInlineCommentDraftStore';

import { ComposerContextRows } from './ComposerContextRows';

describe('composer context rows', () => {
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

    const openRow = async (source: 'chat-quote' | 'file') => {
        useInlineCommentDraftStore.getState().addDraft(target, {
            source, fileLabel: source === 'file' ? '/repo/src/a.ts' : 'source-message', startLine: 1, endLine: 1, code: 'Quoted', language: '', text: 'old words',
        });
        await renderRows();
        await act(async () => { host.querySelector<HTMLElement>('[role="button"][aria-expanded="false"]')?.click(); });
        const element = host.querySelector<HTMLElement>('.cm-editor');
        const view = element && EditorView.findFromDOM(element);
        if (!view) throw new Error('the row did not open its editor');
        return view;
    };
    const send = () => act(async () => saveCommentEditsForSend({ target, attachments: null, t: (key) => key }));
    const pasteImage = (view: EditorView) => act(async () => {
        const data = new dom.DataTransfer();
        data.items.add(new dom.File(['png'], 'shot.png', { type: 'image/png' }));
        const paste = new Event('paste', { bubbles: true, cancelable: true });
        Object.defineProperty(paste, 'clipboardData', { value: data });
        view.contentDOM.dispatchEvent(paste);
    });
    const savedTexts = () => useInlineCommentDraftStore.getState().getDrafts(target).map((draft) => draft.text);

    test('an emptied file comment holds the send and stays open; an emptied quote goes out bare', async () => {
        const error = spyOn(toast, 'error').mockImplementation(() => 'toast');
        try {
            const code = await openRow('file');
            await act(async () => code.dispatch({ changes: { from: 0, to: code.state.doc.length } }));
            await act(async () => { document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })); });
            expect(host.querySelector('.cm-editor')).not.toBeNull();
            expect(error).not.toHaveBeenCalled();
            expect(await send()).toBe('held');
            expect(error).toHaveBeenCalledTimes(1);
            expect(savedTexts()).toEqual(['old words']);

            await act(async () => { root.render(null); });
            useInlineCommentDraftStore.setState({ drafts: {} });
            const quote = await openRow('chat-quote');
            await act(async () => quote.dispatch({ changes: { from: 0, to: quote.state.doc.length } }));
            expect(await send()).toBe('ready');
            expect(savedTexts()).toEqual(['']);
        } finally {
            error.mockRestore();
        }
    });

    test('emptying a file comment while its picture attaches holds the send with a message', async () => {
        const attach = useInputStore.getState().addAttachedFile;
        const error = spyOn(toast, 'error').mockImplementation(() => 'toast');
        try {
            const view = await openRow('file');
            await pasteImage(view);
            useInputStore.setState({ addAttachedFile: async () => {
                await act(async () => view.dispatch({ changes: { from: 0, to: view.state.doc.length } }));
                return true;
            } });
            expect(await saveCommentEditsForSend({ target, attachments: null, t: (key) => key })).toBe('held');
            expect(error).toHaveBeenCalledTimes(1);
            expect(savedTexts()).toEqual(['old words']);
        } finally {
            error.mockRestore();
            useInputStore.setState({ addAttachedFile: attach });
        }
    });

    test('a picture that fails to attach shows one message and keeps the row open until it lands', async () => {
        const attach = useInputStore.getState().addAttachedFile;
        const error = spyOn(toast, 'error').mockImplementation(() => 'toast');
        let lands = false;
        useInputStore.setState({ addAttachedFile: async () => lands });
        try {
            const view = await openRow('chat-quote');
            await pasteImage(view);
            expect(view.state.doc.toString()).toContain('[shot.png]');
            expect(await send()).toBe('held');
            expect(error).toHaveBeenCalledTimes(1);
            expect(host.querySelector('.cm-editor')).not.toBeNull();
            expect(savedTexts()).toEqual(['old words']);
            lands = true;
            expect(await send()).toBe('waited');
            expect(savedTexts()[0]).toContain('[shot.png]');
            expect(host.querySelector('.cm-editor')).toBeNull();
        } finally {
            error.mockRestore();
            useInputStore.setState({ addAttachedFile: attach });
        }
    });

    describe('the date a comment was added', () => {
        let zone: string | undefined;

        beforeEach(() => {
            zone = process.env.TZ;
            process.env.TZ = 'Europe/Brussels';
        });

        afterEach(() => {
            setSystemTime();
            if (zone === undefined) delete process.env.TZ;
            else process.env.TZ = zone;
        });

        const clock = (at: string) => setSystemTime(new Date(at));
        const write = (at: string, text: string) => {
            clock(at);
            useInlineCommentDraftStore.getState().addDraft(target, {
                source: 'chat-quote', fileLabel: 'source-message', startLine: 0, endLine: 0, code: 'Quoted', language: '', text,
            });
        };
        const closedRows = () => [...host.querySelectorAll<HTMLElement>('[role="button"][aria-expanded="false"]')];
        const openHead = () => host.querySelector<HTMLElement>('[role="button"][aria-expanded="true"]');
        const dateOf = (row: Element | null | undefined) => row?.querySelector<HTMLElement>('[title^="Added "]') ?? null;
        const shown = (row: Element | null | undefined) => dateOf(row)?.querySelector('[aria-hidden="true"]')?.textContent;
        const spoken = (row: Element | null | undefined) => dateOf(row)?.querySelector('.sr-only')?.textContent ?? '';
        const added = /^Added Dec 29, 2026, 12:43\sPM$/;

        test('only a comment of another local day has one: day and month when closed, the full time for a screen reader', async () => {
            write('2026-12-29T11:43:45Z', 'three days old');
            // 00:30 on 1 January in Brussels, still 31 December in UTC
            write('2026-12-31T23:30:00Z', 'written today');
            clock('2027-01-01T09:00:00Z');
            await renderRows();

            const [old, fresh] = closedRows();
            expect(shown(old)).toBe('Dec 29');
            expect(added.test(dateOf(old)?.title ?? '')).toBe(true);
            expect(spoken(old)).toBe(dateOf(old)?.title ?? 'none');
            expect(dateOf(old)?.className).toContain('shrink-0');
            // the source label gives way only beside a date, so that the remove button stays in the row
            expect(old.querySelector('[dir="auto"]')?.className).not.toContain('shrink-0');
            expect(fresh.querySelector('[dir="auto"]')?.className).toContain('shrink-0');
            expect(dateOf(old)?.nextElementSibling?.querySelector('[aria-label="Remove"]')).not.toBeNull();
            expect(old.getAttribute('aria-label')).toBeNull();
            expect(dateOf(fresh)).toBeNull();
            expect(fresh.textContent).not.toContain('Jan');
        });

        test('the open row adds the year only when it is another year', async () => {
            write('2026-12-29T11:43:45Z', 'last year');
            write('2027-01-01T09:00:00Z', 'this year');
            clock('2027-01-03T09:00:00Z');
            await renderRows();

            await act(async () => { closedRows()[0].click(); });
            expect(shown(openHead())).toBe('Dec 29, 2026');
            expect(added.test(spoken(openHead()))).toBe(true);
            await act(async () => { closedRows()[0].click(); });
            expect(shown(openHead())).toBe('Jan 1');
        });

        test('a time in the future is another day too, and a damaged one shows no date but keeps the comment', async () => {
            write('2027-01-02T09:00:00Z', 'from tomorrow');
            write('2027-01-01T08:00:00Z', 'damaged');
            clock('2027-01-01T09:00:00Z');
            useInlineCommentDraftStore.setState((state) => ({
                drafts: Object.fromEntries(Object.entries(state.drafts).map(([key, drafts]) => [
                    key, drafts.map((draft) => (draft.text === 'damaged' ? { ...draft, createdAt: 9e15 } : draft)),
                ])),
            }));
            await renderRows();

            const rows = closedRows();
            expect(rows).toHaveLength(2);
            expect(shown(rows.find((row) => row.textContent?.includes('from tomorrow')))).toBe('Jan 2');
            const damaged = rows.find((row) => row.textContent?.includes('damaged'));
            expect(damaged).toBeDefined();
            expect(dateOf(damaged)).toBeNull();
        });

        test('a row on screen gets the new day when the window or the app comes back, without new props', async () => {
            write('2027-01-01T22:58:00Z', 'late');
            clock('2027-01-01T22:59:00Z');
            await renderRows();
            expect(dateOf(closedRows()[0])).toBeNull();

            const back = async (at: string, signal: () => void) => {
                clock(at);
                await act(async () => { signal(); });
                return shown(closedRows()[0]);
            };
            expect(await back('2027-01-01T23:01:00Z', () => window.dispatchEvent(new Event('focus')))).toBe('Jan 1');
            expect(await back('2027-01-01T22:59:00Z', () => document.dispatchEvent(new Event('visibilitychange')))).toBeUndefined();
            expect(await back('2027-01-01T23:01:00Z', () => window.dispatchEvent(new Event('openchamber:system-resume')))).toBe('Jan 1');
        });
    });
});

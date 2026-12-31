import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import type { Root } from 'react-dom/client';

import type { TrackerAPI, TrackerCommentCreateInput, TrackerCommentCreateResult, TrackerItem } from '@/lib/api/types';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
    window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage,
    Element: browser.Element, HTMLElement: browser.HTMLElement, Node: browser.Node, Text: browser.Text,
    HTMLImageElement: browser.HTMLImageElement, HTMLInputElement: browser.HTMLInputElement,
    HTMLTextAreaElement: browser.HTMLTextAreaElement, HTMLAnchorElement: browser.HTMLAnchorElement,
    SVGElement: browser.SVGElement, sessionStorage: browser.sessionStorage,
    Event: browser.Event, CustomEvent: browser.CustomEvent, KeyboardEvent: browser.KeyboardEvent, MouseEvent: browser.MouseEvent,
    MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver,
    getComputedStyle: browser.getComputedStyle.bind(browser), requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser), IS_REACT_ACT_ENVIRONMENT: true,
});
globalThis.fetch = Object.assign(() => new Promise<Response>(() => {}), globalThis.fetch);

const { createRoot } = await import('react-dom/client');

const item = (comments: string[], id: string): TrackerItem => ({
    provider: 'linear', id, identifier: 'ENG-12', title: 'Preview layout', url: 'https://linear.app/acme/issue/ENG-12',
    state: { id: 'started', name: 'In progress', category: 'in-progress' },
    assignee: null, container: { id: 'eng', key: 'ENG', name: 'Engineering' }, priority: 'none', labels: [],
    description: '', comments: comments.map((body, index) => ({ id: `c-${index}`, body, createdAt: null, author: null })),
});

const deferred = <T,>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((res) => { resolve = res; });
    return { promise, resolve };
};

const unreachable = () => Promise.reject(new Error('not used in this test'));

let root: Root;
let host: HTMLDivElement;

beforeEach(async () => {
    const [{ useTrackerAuthStore }, { forgetTrackerReplyDraft, trackerReplyDraftKey }] = await Promise.all([
        import('@/stores/useTrackerAuthStore'),
        import('./trackerReplyDrafts'),
    ]);
    forgetTrackerReplyDraft(trackerReplyDraftKey('linear', '', 'ENG-12'));
    useTrackerAuthStore.getState().resetForRuntimeSwitch();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
});

afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
});

const replyField = () => host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Comment"]');
const replyButton = () => [...host.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Comment');
const shownComments = () => host.querySelector('[data-testid="shown-comments"]')?.textContent ?? '';

const typeInto = async (element: HTMLTextAreaElement, value: string) => {
    const setValue = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value')?.set;
    await act(async () => {
        setValue?.call(element, value);
        element.dispatchEvent(new Event('input', { bubbles: true }));
    });
};

const flush = async () => {
    await act(async () => { await Promise.resolve(); });
};

describe('a tracker comment and the detail read it starts', () => {
    test('shows the posted comment before the older detail read returns, and keeps it when that read does', async () => {
        const older = deferred<{ connected: true; item: TrackerItem }>();
        const newer = deferred<{ connected: true; item: TrackerItem }>();
        const reads: Array<Promise<{ connected: true; item: TrackerItem }>> = [older.promise, newer.promise];
        const posted: TrackerCommentCreateInput[] = [];
        const refreshed: string[] = [];
        let getCalls = 0;

        const trackers: TrackerAPI = {
            providers: unreachable,
            authStatus: unreachable,
            authStart: unreachable,
            authCancel: unreachable,
            authConnectToken: unreachable,
            authSaveOAuthClient: unreachable,
            authDisconnect: unreachable,
            authActivate: unreachable,
            list: unreachable,
            refreshListReads: unreachable,
            refreshItemReads: async (_provider: string, identifier: string) => { refreshed.push(identifier); },
            get: () => {
                const read = reads[getCalls];
                getCalls += 1;
                if (!read) throw new Error('Unexpected detail read');
                return read;
            },
            states: unreachable,
            savedFilters: unreachable,
            updateState: unreachable,
            commentCreate: async (_provider: string, input: TrackerCommentCreateInput): Promise<TrackerCommentCreateResult> => {
                posted.push(input);
                return { connected: true, comment: { id: 'c-9' } };
            },
            mappingGet: unreachable,
            mappingSet: unreachable,
            sessionStatusPost: unreachable,
            preferencesGet: unreachable,
            preferencesSet: unreachable,
        };

        const [{ useTrackerItemDetail }, { TrackerReply }, { I18nProvider }, { RuntimeAPIContext }, { createWebAPIs }] = await Promise.all([
            import('./referenceSources'),
            import('./TrackerReply'),
            import('@/lib/i18n'),
            import('@/contexts/runtimeAPIContext'),
            import('../../../browser/src/api'),
        ]);
        const apis = createWebAPIs();
        const target = item([], 'issue-post-refresh');

        function Probe() {
            const detail = useTrackerItemDetail({ provider: 'linear', id: target.id, identifier: target.identifier }, true);
            return (
                <div>
                    <div data-testid="shown-comments">{detail.detail.status === 'ready' ? (detail.detail.value.comments ?? []).map((comment) => comment.body).join('|') : detail.detail.status}</div>
                    <TrackerReply item={target} onRefresh={detail.refreshFromHost} />
                </div>
            );
        }

        await act(async () => {
            root.render(
                <I18nProvider>
                    <RuntimeAPIContext.Provider value={{ ...apis, trackers }}>
                        <Probe />
                    </RuntimeAPIContext.Provider>
                </I18nProvider>,
            );
        });
        await flush();
        expect(getCalls).toBe(1);

        const field = replyField();
        if (!field) throw new Error('Expected the reply box');
        await typeInto(field, 'Fixed in the next build');
        await act(async () => { replyButton()?.click(); });
        await flush();
        expect(posted).toEqual([{ identifier: 'ENG-12', body: 'Fixed in the next build', account: null }]);
        expect(refreshed).toEqual(['ENG-12']);
        expect(getCalls).toBe(2);

        await act(async () => { newer.resolve({ connected: true, item: item(['Old comment', 'Fixed in the next build'], target.id) }); });
        await flush();
        expect(shownComments()).toContain('Fixed in the next build');

        await act(async () => { older.resolve({ connected: true, item: item(['Old comment'], target.id) }); });
        await flush();
        expect(shownComments()).toContain('Fixed in the next build');
    });
});

test('a disconnect during a refresh retires both the shown detail and the refresh', async () => {
    const [{ readTrackerItemDetail, useTrackerItemDetail }, { useTrackerAuthStore }, { RuntimeAPIContext }, { createWebAPIs }] = await Promise.all([
        import('./referenceSources'),
        import('@/stores/useTrackerAuthStore'),
        import('@/contexts/runtimeAPIContext'),
        import('../../../browser/src/api'),
    ]);
    const account = { id: 'ws-1', name: 'Acme', current: true };
    const connect = () => useTrackerAuthStore.getState().setStatus('linear', { connected: true, account, accounts: [account] });
    const answers: Array<(title: string) => void> = [];
    const trackers: TrackerAPI = {
        ...createWebAPIs().trackers!,
        get: (_provider, itemId) => new Promise((resolve) => {
            answers.push((title) => resolve({ connected: true, item: { ...item([], itemId), title } }));
        }),
    };
    const apis = { ...createWebAPIs(), trackers };
    let refresh: () => Promise<void> = async () => undefined;
    function Probe() {
        refresh = useTrackerItemDetail({ provider: 'linear', id: 'retired', identifier: 'ENG-12' }, true).refresh;
        return null;
    }

    connect();
    await act(async () => root.render(<RuntimeAPIContext.Provider value={apis}><Probe /></RuntimeAPIContext.Provider>));
    await act(async () => answers[0]('warm'));
    let refreshing: Promise<void> = Promise.resolve();
    await act(async () => { refreshing = refresh(); });
    expect(answers).toHaveLength(2);
    await act(async () => root.render(null));

    useTrackerAuthStore.getState().setStatus('linear', { connected: false });
    connect();
    const again = readTrackerItemDetail(trackers, 'linear', 'retired');
    expect(answers).toHaveLength(3);
    answers[2]('after reconnect');
    expect((await again).title).toBe('after reconnect');
    answers[1]('refresh from before');
    await refreshing;
    expect((await readTrackerItemDetail(trackers, 'linear', 'retired')).title).toBe('after reconnect');
});

import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';

import { toast } from '@/components/ui';
import { I18nProvider } from '@/lib/i18n';

import { ChatColumnSessionContext } from '../chatColumnSession';
import { useChatQuoteHighlightStore, type ChatQuoteHighlightStore, type ChatQuoteMark } from '../hooks/chatQuoteHighlightStore';
import { ChatQuoteHighlightLayer } from './ChatQuoteHighlightLayer';
import { emitPageMarkClick, getPageMarks } from './pageQuoteBridge';

const importDom = new Window();
Object.assign(globalThis, { window: importDom, document: importDom.document });
const { createRoot } = await import('react-dom/client');
Reflect.deleteProperty(globalThis, 'window');
Reflect.deleteProperty(globalThis, 'document');
await importDom.happyDOM.close();

type TestRect = { left: number; top: number; right: number; bottom: number; width: number; height: number };

const testRect = (left: number, top: number, width: number, height: number): TestRect => ({
    left, top, right: left + width, bottom: top + height, width, height,
});

class TestHighlight extends Set<Range> {
    priority = 0;
    constructor(...ranges: Range[]) { super(ranges); }
}

class TestResizeObserver {
    static instances: TestResizeObserver[] = [];
    readonly targets = new Set<Element>();
    constructor(readonly callback: ResizeObserverCallback) {
        TestResizeObserver.instances.push(this);
    }
    observe(target: Element) { this.targets.add(target); }
    unobserve(target: Element) { this.targets.delete(target); }
    disconnect() { this.targets.clear(); }
    notify() { this.callback([], this); }
}

const mark = (overrides: Partial<ChatQuoteMark> & { id: string }): ChatQuoteMark => {
    const { number, readOnly = false, ...rest } = overrides;
    const result: ChatQuoteMark = {
        messageId: 'source',
        anchor: { text: 'quoted text', prefix: '', suffix: '', start: 0 },
        comment: 'Comment',
        ...rest,
        readOnly,
    };
    if (!readOnly) result.number = number ?? 1;
    return result;
};

describe('chat quote capsules', () => {
    let dom: Window;
    let restoreGlobals: () => void;
    let root: Root;
    let host: HTMLElement;
    let scrollNode: HTMLElement;
    let messageRoot: HTMLElement;
    let readableRect: DOMRect;
    let scrollRect: DOMRect;
    let scrollRectReads: number;
    let rangeRects: Map<string, TestRect>;
    let frames: Map<number, FrameRequestCallback>;
    let nextFrame: number;
    let highlights: Map<string, TestHighlight>;
    let storeRef: ChatQuoteHighlightStore | null;
    let loadCalls: string[];
    let scrollCalls: string[];
    let loadResult: boolean;
    let scrollResult: boolean;
    let pendingTimeouts: Map<number, { callback: () => void; delay: number }>;
    let nextTimeout: number;
    let originalSetTimeout: typeof dom.setTimeout;
    let originalClearTimeout: typeof dom.clearTimeout;

    beforeEach(() => {
        dom = new Window({ url: 'https://app.test' });
        frames = new Map();
        nextFrame = 0;
        const requestAnimationFrame = (callback: FrameRequestCallback) => {
            frames.set(++nextFrame, callback);
            return nextFrame;
        };
        const cancelAnimationFrame = (id: number) => { frames.delete(id); };
        Object.assign(dom, { requestAnimationFrame, cancelAnimationFrame, Highlight: TestHighlight });
        const highlightsMap = new Map<string, TestHighlight>();
        highlights = highlightsMap;
        Object.defineProperty(dom, 'ResizeObserver', { configurable: true, writable: true, value: TestResizeObserver });
        rangeRects = new Map();
        const rangeClientRects = function(this: Range) {
            const rect = rangeRects.get(this.toString());
            return rect ? [new dom.DOMRect(rect.left, rect.top, rect.width, rect.height)] : [];
        };
        const rangeBoundingRect = function(this: Range) {
            const rect = rangeRects.get(this.toString());
            return rect ? new dom.DOMRect(rect.left, rect.top, rect.width, rect.height) : new dom.DOMRect(0, 0, 0, 0);
        };
        Object.defineProperty(dom.Range.prototype, 'getClientRects', { configurable: true, writable: true, value: rangeClientRects });
        Object.defineProperty(dom.Range.prototype, 'getBoundingClientRect', { configurable: true, writable: true, value: rangeBoundingRect });

        const globals = {
            window: dom,
            document: dom.document,
            navigator: dom.navigator,
            HTMLElement: dom.HTMLElement,
            Element: dom.Element,
            Node: dom.Node,
            DOMRect: dom.DOMRect,
            Event: dom.Event,
            KeyboardEvent: dom.KeyboardEvent,
            MouseEvent: dom.MouseEvent,
            PointerEvent: dom.PointerEvent,
            MutationObserver: dom.MutationObserver,
            ResizeObserver: TestResizeObserver,
            requestAnimationFrame,
            cancelAnimationFrame,
            Highlight: TestHighlight,
            CSS: { highlights: highlightsMap, escape: (value: string) => value },
            getComputedStyle: dom.getComputedStyle.bind(dom),
            localStorage: dom.localStorage,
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

        TestResizeObserver.instances = [];
        host = document.createElement('div');
        document.body.append(host);
        root = createRoot(host);
        scrollNode = document.createElement('div');
        scrollNode.style.position = 'absolute';
        scrollNode.scrollLeft = 20;
        scrollNode.scrollTop = 30;
        scrollRect = new dom.DOMRect(100, 50, 400, 300);
        scrollRectReads = 0;
        scrollNode.getBoundingClientRect = () => {
            scrollRectReads += 1;
            return scrollRect;
        };
        scrollNode.innerHTML = '<div data-message-id="source"><div data-chat-quote-root><p>Earlier quoted text and bold words.</p></div></div>';
        document.body.append(scrollNode);
        messageRoot = scrollNode.querySelector<HTMLElement>('[data-chat-quote-root]')!;
        readableRect = new dom.DOMRect(120, 60, 300, 200);
        messageRoot.getBoundingClientRect = () => readableRect;
        const message = scrollNode.querySelector<HTMLElement>('[data-message-id="source"]')!;
        message.getBoundingClientRect = () => readableRect;
        storeRef = null;
        loadCalls = [];
        scrollCalls = [];
        loadResult = true;
        scrollResult = true;
        pendingTimeouts = new Map();
        nextTimeout = 0;
        originalSetTimeout = dom.setTimeout;
        originalClearTimeout = dom.clearTimeout;
    });

    afterEach(async () => {
        dom.setTimeout = originalSetTimeout;
        dom.clearTimeout = originalClearTimeout;
        await act(async () => { root.unmount(); });
        for (const observer of TestResizeObserver.instances) observer.disconnect();
        dom.close();
        restoreGlobals();
    });

    const frame = async () => act(async () => {
        const pending = [...frames.values()];
        frames.clear();
        pending.forEach((callback) => callback(0));
        await Promise.resolve();
    });

    const settle = async () => {
        for (let round = 0; round < 6 && frames.size > 0; round += 1) await frame();
        await act(async () => { await Promise.resolve(); });
    };

    const mount = async () => {
        function Harness() {
            const store = useChatQuoteHighlightStore();
            storeRef = store;
            return (
                <I18nProvider>
                    <ChatColumnSessionContext.Provider value={{ sessionId: 'session', directory: '/repo' }}>
                        <ChatQuoteHighlightLayer
                            store={store}
                            scrollNode={scrollNode}
                            loadHistoryUntilMessage={async (messageId) => {
                                loadCalls.push(messageId);
                                return loadResult;
                            }}
                            scrollToMessage={async (messageId, options) => {
                                scrollCalls.push(`${messageId}:${options?.behavior ?? 'default'}`);
                                return scrollResult;
                            }}
                        />
                    </ChatColumnSessionContext.Provider>
                </I18nProvider>
            );
        }
        await act(async () => { root.render(<Harness />); });
    };

    const publish = async (marks: ChatQuoteMark[]) => {
        await act(async () => { storeRef?.publishMarks('test', marks); });
        await settle();
    };

    const capsule = (markId: string): HTMLButtonElement | null =>
        scrollNode.querySelector<HTMLButtonElement>(`[data-chat-quote-capsule][data-mark-id="${markId}"]`);

    const capsuleViewportRect = (markId: string) => {
        const element = capsule(markId)!;
        const left = parseFloat(element.style.left) + scrollRect.left - scrollNode.scrollLeft;
        const top = parseFloat(element.style.top) + scrollRect.top - scrollNode.scrollTop;
        return { left, top, right: left + parseFloat(element.style.width), bottom: top + 18 };
    };

    const overlaps = (
        left: { left: number; top: number; right: number; bottom: number },
        right: { left: number; top: number; right: number; bottom: number },
    ): boolean => (
        left.left < right.right && left.right > right.left && left.top < right.bottom && left.bottom > right.top
    );

    test('renders numbered draft capsules while history marks stay capsule-free and underlined', async () => {
        rangeRects.set('quoted text', testRect(140, 110, 80, 20));
        rangeRects.set('bold words', testRect(250, 160, 60, 20));
        await mount();
        await publish([
            mark({ id: 'draft-a', number: 1, readOnly: false, comment: 'Draft note' }),
            mark({
                id: 'sent-b', readOnly: true, ownerMessageId: 'owner-user', comment: 'Sent note',
                anchor: { text: 'bold words', prefix: '', suffix: '', start: 0 },
            }),
        ]);

        const overlay = scrollNode.querySelector<HTMLElement>('[data-chat-quote-overlay]');
        expect(overlay).not.toBeNull();
        expect(overlay?.parentElement).toBe(scrollNode);
        expect(overlay?.classList.contains('pointer-events-none')).toBe(true);
        expect(overlay?.classList.contains('absolute')).toBe(true);

        const draft = capsule('draft-a');
        expect(capsule('sent-b')).toBeNull();
        expect(draft?.classList.contains('pointer-events-auto')).toBe(true);
        expect(draft?.style.left).toBe('60px');
        expect(draft?.style.top).toBe('68px');
        expect(draft?.style.width).toBe('18px');
        expect(draft?.textContent).toBe('1');
        expect(draft?.querySelector('svg')).toBeNull();
        expect(draft?.className).toContain('bg-[var(--primary-base)]');
        expect(draft?.className).toContain('text-[var(--primary-foreground)]');
        expect(draft?.className).not.toContain('bg-foreground/10');
        expect([...highlights.get('oc-chat-quote') ?? []].map((range) => range.toString())).toEqual(['quoted text', 'bold words']);
    });

    test('positions capsules from the scroll container client origin when gutters are present', async () => {
        Object.defineProperty(scrollNode, 'clientLeft', { configurable: true, value: 10 });
        Object.defineProperty(scrollNode, 'clientWidth', { configurable: true, value: 380 });
        rangeRects.set('quoted text', testRect(140, 110, 80, 20));
        await mount();
        await publish([mark({ id: 'draft-a', number: 1 })]);
        expect(capsule('draft-a')?.style.left).toBe('50px');
        expect(capsule('draft-a')?.style.top).toBe('68px');
    });

    test('clamps and offsets comments that start at the same position inside readable bounds', async () => {
        readableRect = new dom.DOMRect(120, 60, 200, 200);
        rangeRects.set('quoted text', testRect(300, 110, 20, 20));
        await mount();
        await publish([
            mark({ id: 'first', number: 1, readOnly: false }),
            mark({ id: 'second', number: 2, readOnly: false }),
        ]);

        const first = capsule('first');
        const second = capsule('second');
        expect(first?.style.left).toBe('200px');
        expect(second?.style.left).toBe('222px');
        expect(first?.style.width).toBe('18px');
        expect(second?.style.width).toBe('18px');
        expect(parseFloat(first?.style.left ?? '0') + parseFloat(first?.style.width ?? '0')).toBeLessThan(parseFloat(second?.style.left ?? '0'));
        expect(parseFloat(second?.style.left ?? '0') + parseFloat(second?.style.width ?? '0')).toBe(240);
    });

    test('keeps capsules below the content top when the first line starts near it', async () => {
        scrollNode.scrollTop = 0;
        rangeRects.set('Earlier quoted text and bold words.', testRect(120, 55, 300, 20));
        rangeRects.set('quoted text', testRect(140, 55, 80, 20));
        await mount();
        await publish([mark({ id: 'near-top', number: 1 })]);

        const placed = capsuleViewportRect('near-top');
        expect(placed).toMatchObject({ left: 140, top: 79 });
        expect(placed.top).toBeGreaterThanOrEqual(scrollRect.top);
    });

    test('keeps an offscreen mark capsule aligned in content coordinates with nonzero scrollTop', async () => {
        scrollNode.scrollTop = 120;
        readableRect = new dom.DOMRect(120, -60, 300, 320);
        rangeRects.set('Earlier quoted text and bold words.', testRect(120, -20, 300, 20));
        rangeRects.set('quoted text', testRect(140, -20, 80, 20));
        await mount();
        await publish([mark({ id: 'above-viewport', number: 1 })]);

        const element = capsule('above-viewport')!;
        const markContentTop = -20 - scrollRect.top + scrollNode.scrollTop;
        expect(element.style.left).toBe('60px');
        expect(element.style.top).toBe(`${markContentTop - 22}px`);
        expect(parseFloat(element.style.top)).toBeLessThan(scrollNode.scrollTop);
        expect(parseFloat(element.style.top)).toBeGreaterThanOrEqual(0);
    });

    test('recomputes on marks, marked DOM, and resize but never on scroll or overlay mutations', async () => {
        rangeRects.set('quoted text', testRect(140, 110, 80, 20));
        await mount();
        await publish([mark({ id: 'draft-a', number: 1 })]);
        expect(capsule('draft-a')?.style.left).toBe('60px');

        rangeRects.set('bold words', testRect(200, 210, 60, 20));
        await publish([
            mark({ id: 'draft-a', number: 1 }),
            mark({
                id: 'draft-b', number: 2, readOnly: false,
                anchor: { text: 'bold words', prefix: '', suffix: '', start: 0 },
            }),
        ]);
        expect(capsule('draft-b')?.style.left).toBe('120px');
        expect(capsule('draft-b')?.style.top).toBe('168px');

        rangeRects.set('quoted text', testRect(150, 130, 80, 20));
        const paragraph = messageRoot.querySelector('p')!;
        await act(async () => {
            paragraph.firstChild!.textContent = `${paragraph.firstChild!.textContent}!`;
            await Promise.resolve();
        });
        expect(frames.size).toBeGreaterThan(0);
        await settle();
        expect(capsule('draft-a')?.style.left).toBe('70px');
        expect(capsule('draft-a')?.style.top).toBe('88px');

        readableRect = new dom.DOMRect(120, 60, 100, 200);
        rangeRects.set('quoted text', testRect(280, 130, 20, 20));
        await act(async () => {
            for (const observer of TestResizeObserver.instances) observer.notify();
        });
        await settle();
        expect(capsule('draft-a')?.style.left).toBe('122px');

        const reads = scrollRectReads;
        scrollNode.scrollLeft = 0;
        scrollNode.scrollTop = 90;
        await act(async () => {
            scrollNode.dispatchEvent(new Event('scroll', { bubbles: true }));
            document.dispatchEvent(new Event('scroll', { bubbles: true }));
            await Promise.resolve();
        });
        expect(scrollRectReads).toBe(reads);
        expect(frames.size).toBe(0);
        expect(capsule('draft-a')?.style.left).toBe('122px');
        expect(capsule('draft-a')?.style.top).toBe('88px');

        const overlay = scrollNode.querySelector<HTMLElement>('[data-chat-quote-overlay]')!;
        const readsBeforeOverlayMutation = scrollRectReads;
        await act(async () => {
            overlay.append(document.createElement('span'));
            await Promise.resolve();
            await Promise.resolve();
        });
        expect(frames.size).toBe(0);
        expect(scrollRectReads).toBe(readsBeforeOverlayMutation);
    });

    test('draft capsule clicks open the popover, focus the mark, and outside clicks close it', async () => {
        rangeRects.set('quoted text', testRect(140, 110, 80, 20));
        await mount();
        await publish([
            mark({
                id: 'draft-a', number: 1, readOnly: false, comment: 'Draft note',
                updateComment: () => true,
                remove: () => undefined,
            }),
        ]);

        const draftCapsule = capsule('draft-a')!;
        await act(async () => { draftCapsule.click(); });
        expect(document.body.textContent).toContain('Draft note');
        expect(document.querySelector('button[aria-label="Edit comment"]')).not.toBeNull();
        expect(document.querySelector('button[aria-label="Remove"]')).not.toBeNull();
        expect(document.querySelector('[data-chat-quote-number="1"]')).not.toBeNull();
        expect([...highlights.get('oc-chat-quote-focus') ?? []].map((range) => range.toString())).toEqual(['quoted text']);

        await act(async () => {
            draftCapsule.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        });
        expect(document.body.textContent).toContain('Draft note');

        await act(async () => {
            document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        });
        expect(document.body.textContent).not.toContain('Draft note');

        await act(async () => { draftCapsule.click(); });
        await act(async () => { document.querySelector<HTMLButtonElement>('button[aria-label="Edit comment"]')?.click(); });
        expect(document.querySelector('textarea')).not.toBeNull();
    });

    test('a press outside, such as Send, saves the comment being edited, and a refused save keeps the editor open', async () => {
        rangeRects.set('quoted text', testRect(140, 110, 80, 20));
        const saved: string[] = [];
        let accepts = false;
        await mount();
        await publish([mark({
            id: 'draft-a', number: 1, readOnly: false, comment: 'Draft note',
            updateComment: (text) => { if (accepts) saved.push(text); return accepts; },
        })]);
        await act(async () => { capsule('draft-a')?.click(); });
        await act(async () => { document.querySelector<HTMLButtonElement>('button[aria-label="Edit comment"]')?.click(); });
        const field = document.querySelector('textarea');
        if (!field) throw new Error('the editor did not open');
        await act(async () => {
            Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set?.call(field, 'Edited note');
            field.dispatchEvent(new Event('input', { bubbles: true }));
        });
        const pressOutside = () => act(async () => { document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })); });

        await pressOutside();
        expect(document.querySelector('textarea')?.value).toBe('Edited note');
        accepts = true;
        await pressOutside();
        expect(saved).toEqual(['Edited note']);
        expect(document.querySelector('textarea')).toBeNull();
    });

    for (const place of ['its number', 'a mark in a page']) {
        test(`pressing ${place} saves the comment being edited`, async () => {
            rangeRects.set('quoted text', testRect(140, 110, 80, 20));
            const saved: string[] = [];
            await mount();
            const page = { text: 'page words', prefix: '', suffix: '', start: 0, page: { partId: 'page-part' } };
            await publish([
                mark({ id: 'draft-a', number: 1, readOnly: false, comment: 'Draft note', updateComment: (text) => { saved.push(text); return true; } }),
                mark({ id: 'page-b', number: 2, readOnly: false, comment: 'Page note', anchor: page, updateComment: () => true }),
            ]);
            await act(async () => { capsule('draft-a')?.click(); });
            await act(async () => { document.querySelector<HTMLButtonElement>('button[aria-label="Edit comment"]')?.click(); });
            const field = document.querySelector('textarea');
            if (!field) throw new Error('the editor did not open');
            await act(async () => {
                Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set?.call(field, 'Edited note');
                field.dispatchEvent(new Event('input', { bubbles: true }));
            });
            await act(async () => {
                if (place === 'its number') capsule('draft-a')?.click();
                else emitPageMarkClick({ partId: 'page-part', markId: 'page-b', measure: () => new DOMRect(1, 1, 10, 10), portalTarget: null });
            });
            expect(saved).toEqual(['Edited note']);
            expect(document.querySelector('textarea')).toBeNull();
        });
    }

    test('scrolling past an edited quote that cannot be saved shows one message', async () => {
        rangeRects.set('quoted text', testRect(140, 110, 80, 20));
        const error = spyOn(toast, 'error').mockImplementation(() => 'toast');
        try {
            await mount();
            await publish([mark({ id: 'draft-a', number: 1, readOnly: false, comment: 'Draft note', updateComment: () => false })]);
            await act(async () => { capsule('draft-a')?.click(); });
            await act(async () => { document.querySelector<HTMLButtonElement>('button[aria-label="Edit comment"]')?.click(); });
            await act(async () => { messageRoot.textContent = ''; });
            await settle();
            for (let step = 0; step < 3; step += 1) {
                await act(async () => { scrollNode.dispatchEvent(new Event('scroll', { bubbles: true })); });
                await frame();
            }
            expect(error).toHaveBeenCalledTimes(1);
            expect(document.querySelector('textarea')).not.toBeNull();
        } finally {
            error.mockRestore();
        }
    });

    test('history underline click opens the read-only popover without a capsule and jump navigates', async () => {
        rangeRects.set('bold words', testRect(250, 160, 60, 20));
        await mount();
        await publish([mark({
            id: 'sent-b', readOnly: true, ownerMessageId: 'owner-user', comment: 'Sent note',
            anchor: { text: 'bold words', prefix: '', suffix: '', start: 0 },
        })]);
        expect(capsule('sent-b')).toBeNull();
        expect(scrollNode.querySelector('[data-chat-quote-capsule]')).toBeNull();

        await act(async () => {
            scrollNode.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 280, clientY: 170 }));
        });
        expect(document.body.textContent).toContain('Sent note');
        expect(document.querySelector('textarea')).toBeNull();
        expect(document.querySelector('button[aria-label="Edit comment"]')).toBeNull();
        expect(document.querySelector('button[aria-label="Remove"]')).toBeNull();
        expect(document.querySelector('[data-chat-quote-number]')).toBeNull();
        const jump = [...document.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.includes('Jump to the user message'));
        expect(jump).toBeDefined();

        await act(async () => {
            jump?.click();
            await Promise.resolve();
            await Promise.resolve();
            await Promise.resolve();
        });
        expect(loadCalls).toEqual(['owner-user']);
        expect(scrollCalls).toEqual(['owner-user:auto']);
        expect(document.body.textContent).not.toContain('Sent note');
        expect(loadResult).toBe(true);
        expect(scrollResult).toBe(true);
    });

    test('history underline hover opens the read-only popover without a capsule', async () => {
        rangeRects.set('bold words', testRect(250, 160, 60, 20));
        Object.defineProperty(dom, 'setTimeout', {
            configurable: true,
            writable: true,
            value: (callback: () => void, delay = 0) => {
                pendingTimeouts.set(++nextTimeout, { callback, delay });
                return nextTimeout;
            },
        });
        Object.defineProperty(dom, 'clearTimeout', {
            configurable: true,
            writable: true,
            value: (id: number) => { pendingTimeouts.delete(id); },
        });
        await mount();
        await publish([mark({
            id: 'sent-b', readOnly: true, ownerMessageId: 'owner-user', comment: 'Sent note',
            anchor: { text: 'bold words', prefix: '', suffix: '', start: 0 },
        })]);
        expect(capsule('sent-b')).toBeNull();

        await act(async () => {
            scrollNode.dispatchEvent(new PointerEvent('pointermove', {
                bubbles: true, pointerType: 'mouse', buttons: 0, clientX: 280, clientY: 170,
            }));
        });
        const pending = [...pendingTimeouts.entries()];
        expect(pending.map(([, timer]) => timer.delay)).toEqual([400]);
        await act(async () => {
            pending[0]?.[1].callback();
            pendingTimeouts.delete(pending[0]?.[0] ?? 0);
        });
        expect(document.body.textContent).toContain('Sent note');
        expect(document.querySelector('button[aria-label="Edit comment"]')).toBeNull();
        expect(document.querySelector('button[aria-label="Remove"]')).toBeNull();
        expect(document.querySelector('[data-chat-quote-number]')).toBeNull();
        expect([...highlights.get('oc-chat-quote-focus') ?? []].map((range) => range.toString())).toEqual(['bold words']);
    });

    test('history underline touch tap opens the read-only popover without a capsule', async () => {
        rangeRects.set('bold words', testRect(250, 160, 60, 20));
        await mount();
        await publish([mark({
            id: 'sent-b', readOnly: true, ownerMessageId: 'owner-user', comment: 'Sent note',
            anchor: { text: 'bold words', prefix: '', suffix: '', start: 0 },
        })]);
        expect(capsule('sent-b')).toBeNull();

        await act(async () => {
            scrollNode.dispatchEvent(new PointerEvent('pointerdown', {
                bubbles: true, pointerType: 'touch', clientX: 280, clientY: 170,
            }));
            scrollNode.dispatchEvent(new MouseEvent('click', {
                bubbles: true, cancelable: true, clientX: 280, clientY: 170,
            }));
        });
        expect(document.body.textContent).toContain('Sent note');
        expect(document.querySelector('button[aria-label="Edit comment"]')).toBeNull();
        expect(document.querySelector('button[aria-label="Remove"]')).toBeNull();
        expect(document.querySelector('[data-chat-quote-number]')).toBeNull();
        expect(document.body.textContent).toContain('Jump to the user message');
    });

    test('leaves non-UI page marks to the page bridge instead of drawing overlay capsules', async () => {
        rangeRects.set('quoted text', testRect(140, 110, 80, 20));
        await mount();
        await publish([mark({
            id: 'page-mark', readOnly: true, ownerMessageId: 'owner-user', comment: 'Page note',
            anchor: { text: 'quoted text', prefix: '', suffix: '', start: 0, page: { partId: 'page-part' } },
        })]);
        expect(scrollNode.querySelector('[data-chat-quote-overlay]')).toBeNull();
        expect(scrollNode.querySelector('[data-chat-quote-capsule]')).toBeNull();
        const pageMarks = getPageMarks('page-part');
        expect(pageMarks.map(({ id, readOnly }) => ({ id, readOnly }))).toEqual([
            { id: 'page-mark', readOnly: true },
        ]);
        expect('number' in pageMarks[0]!).toBe(false);
    });

    const captureHoverTimers = () => {
        Object.defineProperty(dom, 'setTimeout', {
            configurable: true,
            writable: true,
            value: (callback: () => void, delay = 0) => {
                pendingTimeouts.set(++nextTimeout, { callback, delay });
                return nextTimeout;
            },
        });
        Object.defineProperty(dom, 'clearTimeout', {
            configurable: true,
            writable: true,
            value: (id: number) => { pendingTimeouts.delete(id); },
        });
    };

    test('crossing another quote on the way to Edit keeps the original comment open', async () => {
        captureHoverTimers();
        rangeRects.set('quoted text', testRect(140, 110, 100, 20));
        rangeRects.set('bold words', testRect(140, 170, 100, 20));
        await mount();
        await publish([
            mark({ id: 'upper', comment: 'Upper note' }),
            mark({
                id: 'lower', number: 2, comment: 'Lower note', updateComment: () => true,
                anchor: { text: 'bold words', prefix: '', suffix: '', start: 0 },
            }),
        ]);
        await act(async () => { capsule('lower')!.click(); });
        const edit = document.querySelector<HTMLButtonElement>('button[aria-label="Edit comment"]')!;
        const move = (target: HTMLElement, clientY: number) => target.dispatchEvent(new PointerEvent('pointermove', {
            bubbles: true, pointerType: 'mouse', buttons: 0, clientX: 200, clientY,
        }));
        await act(async () => { move(scrollNode, 128); });
        expect([...pendingTimeouts.values()].some(timer => timer.delay === 400)).toBe(true);
        await act(async () => { move(edit, 115); });
        await act(async () => {
            for (const timer of [...pendingTimeouts.values()]) timer.callback();
        });
        expect(document.body.textContent).toContain('Lower note');
        await act(async () => { edit.click(); });
        expect(document.querySelector('textarea')?.value).toBe('Lower note');
    });

    test('hovering a capsule keeps the delayed hover behavior and opens its popover', async () => {
        rangeRects.set('quoted text', testRect(140, 110, 80, 20));
        captureHoverTimers();
        await mount();
        await publish([mark({ id: 'draft-a', number: 1, readOnly: false, comment: 'Hover note' })]);

        const draftCapsule = capsule('draft-a')!;
        await act(async () => {
            draftCapsule.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', buttons: 0 }));
        });
        const pending = [...pendingTimeouts.entries()];
        expect(pending.map(([, timer]) => timer.delay)).toEqual([400]);
        await act(async () => {
            pending[0]?.[1].callback();
            pendingTimeouts.delete(pending[0]?.[0] ?? 0);
        });
        expect(document.body.textContent).toContain('Hover note');
        expect([...highlights.get('oc-chat-quote-focus') ?? []].map((range) => range.toString())).toEqual(['quoted text']);
    });

    test('places capsules off text lines on later lines and offsets duplicates without covering text', async () => {
        scrollNode.innerHTML = '<div data-message-id="source"><div data-chat-quote-root><p>first line occupies the width</p><p>before quoted text after</p></div></div>';
        messageRoot = scrollNode.querySelector<HTMLElement>('[data-chat-quote-root]')!;
        messageRoot.getBoundingClientRect = () => readableRect;
        const sourceMessage = scrollNode.querySelector<HTMLElement>('[data-message-id="source"]')!;
        sourceMessage.getBoundingClientRect = () => readableRect;
        const firstLine = testRect(120, 80, 300, 20);
        const secondLine = testRect(120, 110, 300, 20);
        rangeRects.set('first line occupies the width', firstLine);
        rangeRects.set('before quoted text after', secondLine);
        rangeRects.set('quoted text', testRect(140, 110, 80, 20));
        await mount();
        await publish([
            mark({ id: 'first', number: 1, readOnly: false, comment: 'First' }),
            mark({ id: 'second', number: 2, readOnly: false, comment: 'Second' }),
        ]);

        const first = capsule('first')!;
        const second = capsule('second')!;
        expect(parseFloat(second.style.left)).toBeGreaterThan(parseFloat(first.style.left));
        expect(second.style.top).toBe(first.style.top);
        const firstRect = capsuleViewportRect('first');
        const secondRect = capsuleViewportRect('second');
        expect(firstRect).toMatchObject({ left: 140, top: 134 });
        expect(secondRect).toMatchObject({ left: 162, top: 134 });
        expect(firstRect.left).toBeGreaterThanOrEqual(readableRect.left);
        expect(secondRect.right).toBeLessThanOrEqual(readableRect.right);
        expect(overlaps(firstRect, firstLine)).toBe(false);
        expect(overlaps(firstRect, secondLine)).toBe(false);
        expect(overlaps(secondRect, firstLine)).toBe(false);
        expect(overlaps(secondRect, secondLine)).toBe(false);
        expect(firstRect.top).not.toBe(110 - 18 - 4);
    });

    test('uses the owning message column bounds instead of the outer scroll viewport', async () => {
        scrollRect = new dom.DOMRect(0, 50, 600, 300);
        scrollNode.innerHTML = '<div class="chat-message-column"><div data-message-id="source"><div data-chat-quote-root><p>first line fills</p><p>before quoted text after</p></div></div></div>';
        const column = scrollNode.querySelector<HTMLElement>('.chat-message-column')!;
        column.getBoundingClientRect = () => new dom.DOMRect(80, 60, 430, 200);
        messageRoot = scrollNode.querySelector<HTMLElement>('[data-chat-quote-root]')!;
        messageRoot.getBoundingClientRect = () => new dom.DOMRect(120, 60, 300, 200);
        scrollNode.querySelector<HTMLElement>('[data-message-id="source"]')!.getBoundingClientRect = () => new dom.DOMRect(120, 60, 300, 200);
        const firstLine = testRect(120, 80, 300, 20);
        const secondLine = testRect(120, 110, 300, 20);
        rangeRects.set('first line fills', firstLine);
        rangeRects.set('before quoted text after', secondLine);
        rangeRects.set('quoted text', testRect(160, 110, 60, 20));
        await mount();
        await publish([mark({ id: 'column-mark', number: 1 })]);

        const placed = capsuleViewportRect('column-mark');
        expect(placed).toMatchObject({ left: 80, top: 111, right: 98 });
        expect(placed.left).toBeGreaterThanOrEqual(80);
        expect(placed.right).toBeLessThanOrEqual(510);
        expect(overlaps(placed, firstLine)).toBe(false);
        expect(overlaps(placed, secondLine)).toBe(false);
    });

    test('follows its line when a neighbouring message pushes it', async () => {
        rangeRects.set('quoted text', testRect(140, 110, 80, 20));
        await mount();
        await publish([mark({ id: 'draft-a', number: 1 })]);
        expect(capsule('draft-a')?.style.top).toBe('68px');

        const sibling = document.createElement('div');
        sibling.setAttribute('data-message-id', 'unmarked');
        scrollNode.prepend(sibling);
        rangeRects.set('quoted text', testRect(140, 150, 80, 20));
        readableRect = new dom.DOMRect(120, 100, 300, 200);
        await act(async () => { await Promise.resolve(); });
        await settle();
        expect(capsule('draft-a')?.style.top).toBe('108px');

        rangeRects.set('quoted text', testRect(140, 190, 80, 20));
        readableRect = new dom.DOMRect(120, 140, 300, 200);
        await act(async () => { sibling.setAttribute('style', 'height: 40px'); });
        await settle();
        expect(capsule('draft-a')?.style.top).toBe('148px');
    });

    test('a reply streaming in a long transcript costs one line box per update', async () => {
        for (let index = 0; index < 400; index += 1) {
            const message = document.createElement('div');
            message.setAttribute('data-message-id', `past-${index}`);
            message.textContent = `Past answer ${index}`;
            const box = new dom.DOMRect(120, 1000 + index * 100, 300, 80);
            message.getBoundingClientRect = () => box;
            scrollNode.append(message);
        }
        const streaming = document.createElement('p');
        streaming.textContent = 'Live answer';
        scrollNode.append(streaming);
        rangeRects.set('quoted text', testRect(140, 110, 80, 20));
        await mount();

        const measured: string[] = [];
        const measure = dom.Range.prototype.getClientRects;
        dom.Range.prototype.getClientRects = function () {
            measured.push(this.toString());
            return measure.call(this);
        };
        await publish([mark({ id: 'draft-a', number: 1 })]);
        expect(capsule('draft-a')).not.toBeNull();
        expect(measured.some((text) => text.startsWith('Past answer'))).toBe(false);

        measured.length = 0;
        const updates = 30;
        for (let update = 0; update < updates; update += 1) {
            await act(async () => {
                streaming.firstChild!.textContent += ' word';
                streaming.append(document.createElement('b'));
                await Promise.resolve();
            });
            await settle();
        }
        expect(measured).toEqual(Array.from({ length: updates }, () => 'quoted text'));
    });

    test('derives each mark direction from its own range start element in mixed-direction messages', async () => {
        scrollNode.innerHTML = '<div data-message-id="source" style="direction: rtl"><div data-chat-quote-root><p style="direction: ltr">before left quote after</p><p style="direction: rtl">before right quote after</p></div></div>';
        messageRoot = scrollNode.querySelector<HTMLElement>('[data-chat-quote-root]')!;
        messageRoot.getBoundingClientRect = () => readableRect;
        const sourceMessage = scrollNode.querySelector<HTMLElement>('[data-message-id="source"]')!;
        sourceMessage.getBoundingClientRect = () => readableRect;
        rangeRects.set('before left quote after', testRect(130, 110, 260, 20));
        rangeRects.set('before right quote after', testRect(130, 160, 260, 20));
        rangeRects.set('left quote', testRect(140, 110, 60, 20));
        rangeRects.set('right quote', testRect(300, 160, 40, 20));
        await mount();
        await publish([
            mark({
                id: 'ltr-mark', number: 1,
                anchor: { text: 'left quote', prefix: '', suffix: '', start: 0 },
            }),
            mark({
                id: 'rtl-mark', number: 2, readOnly: false,
                anchor: { text: 'right quote', prefix: '', suffix: '', start: 0 },
            }),
        ]);

        expect(capsule('ltr-mark')?.style.left).toBe('60px');
        expect(capsule('ltr-mark')?.style.top).toBe('68px');
        expect(capsule('rtl-mark')?.style.left).toBe('242px');
        expect(capsule('rtl-mark')?.style.top).toBe('118px');
    });

    test('toggles an open capsule closed on touch taps with one click owner', async () => {
        rangeRects.set('quoted text', testRect(140, 110, 80, 20));
        await mount();
        await publish([mark({ id: 'draft-a', number: 1, comment: 'Touch note' })]);
        const target = capsule('draft-a')!;
        const tap = async () => act(async () => {
            target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
            target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        });

        await tap();
        expect(document.body.textContent).toContain('Touch note');
        await tap();
        expect(document.body.textContent).not.toContain('Touch note');
    });
});

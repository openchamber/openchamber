import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { useChatTimelineScroll, type TimelineListHandle } from './useChatTimelineScroll';
import { requestGuestSessionFocus, requestMessageFocus, releaseMessageFocusOutside } from '@/lib/router/messageFocus';
import { dispatchNavigationRelease, dispatchPageWaiting, dispatchTabStep } from '@/components/chat/lib/scroll/timelineScrollIntent';
import { isWaitingPageRevealPending, releaseWaitingPageRevealOutside, revealWaitingPage } from '@/sync/request-reveal';
import { KeepAlive } from '@/components/ui/KeepAlive';
import { readSessionScrollPosition, rememberSessionScrollPosition } from '@/components/chat/lib/scroll/sessionScrollMemory';
import type { MessageViewportAnchor } from '@/components/chat/lib/scroll/messageViewportAnchor';
import type { UnreadReplyEntry } from '@/components/chat/timeline/types';
import { holdLayoutAnimation } from '@/lib/layoutAnimation';
import { announceOwnTurn, createTurnAnchorMemory, dropTailAnchor } from '@/components/chat/lib/scroll/turnAnchor';

let root: Root;
let node: HTMLDivElement;
let scroll: ReturnType<typeof useChatTimelineScroll>;
let frames: Map<number, FrameRequestCallback>;
let subscribers: Set<() => void>;
let writes: number;
let listOffsets: number[];
let loads: number;
let missing: number;
let checkLinkedMessage: (() => Promise<'exists' | 'missing'>) | undefined;
let contentLength: number;
let lastRowBottom: number | null;
let working: boolean;
let dom: Window;
let alignAnchor: (anchor: MessageViewportAnchor) => 'aligned' | 'missing';
let unreadEntry: UnreadReplyEntry | null;
let rowTop: number;
let contentTop: number;
const descriptors = new Map<string, PropertyDescriptor | undefined>();

function Harness() {
    scroll = useChatTimelineScroll({
        currentSessionId: 'session', currentSessionKey: 'runtime\n/repo\nsession', composerOverlayHeight: 0,
        messageListRef: { current: {
            alignViewportAnchor: (anchor) => alignAnchor(anchor),
            entryUnread: () => unreadEntry,
        } }, sessionIsWorking: working,
        checkLinkedMessage,
        loadHistoryUntilMessage: async () => { loads += 1; return false; },
        onLinkedMessageMissing: () => { missing += 1; },
    });
    const { registerList } = scroll;
    React.useLayoutEffect(() => {
        const list: TimelineListHandle = {
            getScrollableNode: () => node,
            getState: () => ({
                data: lastRowBottom === null ? [] : [0], scroll: node.scrollTop, scrollLength: 500, contentLength, contentTop,
                positionAtIndex: () => (lastRowBottom === null ? undefined : rowTop), sizeAtIndex: () => (lastRowBottom === null ? undefined : Math.max(1, lastRowBottom - rowTop)),
                listen: (_type, callback) => {
                    const notify = () => callback(contentLength);
                    subscribers.add(notify);
                    return () => { subscribers.delete(notify); };
                },
            }),
            scrollToEnd: () => { writes += 1; }, scrollToOffset: ({ offset }) => { listOffsets.push(offset); }, scrollToIndex: () => {},
        };
        registerList(list);
        return () => registerList(null);
    }, [registerList]);
    return null;
}

const render = async (mode: 'visible' | 'hidden') => {
    await act(async () => root.render(<React.Activity mode={mode}><Harness /></React.Activity>));
};
const frame = async () => {
    const pending = [...frames.values()];
    frames.clear();
    await act(async () => { for (const callback of pending) callback(performance.now()); });
};

beforeEach(() => {
    dom = new Window({ url: 'https://app.test' });
    frames = new Map(); subscribers = new Set(); writes = 0; listOffsets = []; loads = 0; missing = 0; checkLinkedMessage = undefined; contentLength = 2000; lastRowBottom = null; working = true; alignAnchor = () => 'missing'; unreadEntry = null; rowTop = 0; contentTop = 0;
    rememberSessionScrollPosition('runtime\n/repo\nsession', null);
    let nextFrame = 0;
    const request = (callback: FrameRequestCallback) => { frames.set(++nextFrame, callback); return nextFrame; };
    const cancel = (id: number) => { frames.delete(id); };
    Object.assign(dom, { requestAnimationFrame: request, cancelAnimationFrame: cancel });
    const globals = {
        window: dom,
        document: dom.document,
        HTMLElement: dom.HTMLElement,
        Element: dom.Element,
        CustomEvent: dom.CustomEvent,
        WheelEvent: dom.WheelEvent,
        // happy-dom supports every property; this is a desktop engine, where
        // the follow draws its own glide.
        CSS: { escape: dom.CSS.escape.bind(dom.CSS), supports: () => false },
        localStorage: dom.localStorage,
        sessionStorage: dom.sessionStorage,
        getComputedStyle: dom.getComputedStyle.bind(dom),
        requestAnimationFrame: request,
        cancelAnimationFrame: cancel,
        MutationObserver: undefined,
        ResizeObserver: undefined,
        IS_REACT_ACT_ENVIRONMENT: true,
    };
    for (const [name, value] of Object.entries(globals)) {
        descriptors.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
        Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }
    node = document.createElement('div'); document.body.append(node);
    Object.defineProperties(node, { scrollHeight: { value: 2000 }, clientHeight: { value: 500 } });
    node.scrollTo = () => { writes += 1; };
    const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
    await act(async () => root.unmount());
    releaseMessageFocusOutside(null);
    for (const [name, descriptor] of descriptors) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
    }
    descriptors.clear();
    await dom.happyDOM.close();
});

test('growth moves nothing, also after the effects reconnect', async () => {
    await render('visible'); await frame();
    node.scrollTop = 100;
    act(() => scroll.onTimelineDataChange());
    const stale = [...frames.values()];
    await render('hidden');
    expect(frames.size).toBe(0);
    expect(subscribers.size).toBe(0);
    await render('visible'); await frame();
    expect(subscribers.size).toBe(1);
    node.scrollTop = 100;
    act(() => { for (const callback of stale) callback(performance.now()); });
    act(() => { scroll.onTimelineDataChange(); scroll.onTimelineDataChange(); });
    for (let i = 0; i < 5; i++) await frame();
    expect(node.scrollTop).toBe(100);
});

test('opens a session at the first unread reply when the missed stretch is taller than the screen', async () => {
    unreadEntry = { rowKey: 'line:r1', messageId: 'a2', index: 0 };
    rowTop = 1200;
    lastRowBottom = 2000;
    const anchors: MessageViewportAnchor[] = [];
    alignAnchor = (anchor) => { anchors.push(anchor); node.scrollTop = 700; return 'aligned'; };
    await render('visible'); await frame();
    expect(anchors[0]).toMatchObject({ rowKey: 'line:r1', messageId: 'a2', offsetTop: 12 });
    expect(node.scrollTop).toBe(700);
    expect(writes).toBe(0);
    expect(await scroll.restoreSnapshot()).toBe(true);
    expect(writes).toBe(0);
});

test('the space below the last row lowers the height a missed stretch must reach', async () => {
    contentLength = 2300;
    unreadEntry = { rowKey: 'line:r1', messageId: 'a2', index: 0 };
    rowTop = 1600;
    lastRowBottom = 2000;
    const anchors: MessageViewportAnchor[] = [];
    alignAnchor = (anchor) => { anchors.push(anchor); return 'aligned'; };
    await render('visible'); await frame();
    expect(anchors[0]?.rowKey).toBe('line:r1');
});

test('leaves the session on the end when the unread reply already shows there', async () => {
    unreadEntry = { rowKey: 'step:a1', messageId: 'a1', index: 0 };
    rowTop = 1600;
    lastRowBottom = 2000;
    const anchors: MessageViewportAnchor[] = [];
    alignAnchor = (anchor) => { anchors.push(anchor); return 'aligned'; };
    await render('visible'); await frame();
    expect(anchors).toEqual([]);
    expect(node.scrollTop).toBe(1500);
});

test('a message link still wins over the unread reply start', async () => {
    unreadEntry = { rowKey: 'line:r1', messageId: 'a2', index: 0 };
    rowTop = 400;
    act(() => requestMessageFocus('session', 'linked'));
    const anchors: MessageViewportAnchor[] = [];
    alignAnchor = (anchor) => { anchors.push(anchor); return 'aligned'; };
    await render('visible'); await frame();
    expect(anchors[0]).toMatchObject({ messageId: 'linked' });
    expect(anchors[0]?.rowKey).toBeUndefined();
});

test('a tall unread reply wins over the remembered position', async () => {
    rememberSessionScrollPosition('runtime\n/repo\nsession', { messageId: 'saved', offsetTop: 10 });
    unreadEntry = { rowKey: 'line:r1', messageId: 'a2', index: 0 };
    rowTop = 1200;
    lastRowBottom = 2000;
    const anchors: MessageViewportAnchor[] = [];
    alignAnchor = (anchor) => { anchors.push(anchor); return 'aligned'; };
    await render('visible'); await frame();
    expect(anchors[0]?.rowKey).toBe('line:r1');
});

test('a short unread reply leaves the remembered position in place', async () => {
    rememberSessionScrollPosition('runtime\n/repo\nsession', { messageId: 'saved', offsetTop: 10 });
    unreadEntry = { rowKey: 'step:a1', messageId: 'a1', index: 0 };
    rowTop = 1600;
    lastRowBottom = 2000;
    const anchors: MessageViewportAnchor[] = [];
    alignAnchor = (anchor) => { anchors.push(anchor); return 'aligned'; };
    await render('visible'); await frame();
    expect(anchors[0]).toMatchObject({ messageId: 'saved', offsetTop: 10 });
});

test('an Electron column restores its own spacer after a transcript is rebuilt, including after a background wake', () => {
    Object.defineProperty(window, '__OPENCHAMBER_ELECTRON__', { configurable: true, value: { runtime: 'electron' } });
    const memory = createTurnAnchorMemory();
    const content = (attributes: string, extraRows = '') => `<div><div></div><div ${attributes}><div data-transcript-turn="turn"><div></div></div>${extraRows}</div><div></div></div>`;
    node.innerHTML = content('data-anchor-turn="turn"');
    memory.capture('key', node);

    node.innerHTML = content('');
    createTurnAnchorMemory().restore('key', 'session', node);
    expect(node.querySelector('[data-turn-spacer]')).toBeNull();
    memory.restore('key', 'session', node);
    expect(node.querySelector<HTMLElement>('[data-transcript-turn]')?.style.minHeight).toBe('488px');

    node.innerHTML = content('', '<div data-transcript-turn="wake"><div></div></div>');
    memory.restore('key', 'session', node);
    expect(node.querySelector('[data-turn-spacer]')?.getAttribute('data-transcript-turn')).toBe('wake');

    node.innerHTML = content('data-anchor-turn="turn" data-anchor-tailed');
    const tail = node.querySelector('[data-transcript-turn] > div')!;
    tail.setAttribute('data-anchor-tail', '');
    tail.innerHTML = '<div data-list-row="tail"></div>';
    memory.capture('key', node);
    node.innerHTML = content('');
    announceOwnTurn('session', 'failed');
    memory.restore('key', 'session', node);
    dropTailAnchor(node, 'session');
    memory.restore('key', 'session', node);
    expect(node.querySelector('[data-turn-spacer]')).toBeNull();

    node.innerHTML = content('');
    memory.capture('following', node, true);
    memory.capture('reading', node);
    node.innerHTML = content('', '<div data-transcript-turn="queued"><div data-turn-id><div data-user-message-bubble></div></div></div>');
    memory.restore('reading', 'session', node);
    expect(node.querySelector('[data-turn-spacer]')).toBeNull();
    memory.restore('following', 'session', node);
    expect(node.querySelector('[data-turn-spacer]')?.getAttribute('data-transcript-turn')).toBe('queued');
});

for (const leaving of ['first reading position', 'changed reading position', 'end'] as const) {
    test(`captures ${leaving} before a retained transcript hides and restores on return`, async () => {
        const key = `retained-${leaving}`;
        rememberSessionScrollPosition(key, leaving === 'first reading position' ? null : { messageId: 'message', offsetTop: -10 });
        let aNode: HTMLElement | null = null;
        const alignments: MessageViewportAnchor[] = [];
        type AnchorHandle = { alignViewportAnchor: (anchor: MessageViewportAnchor) => 'aligned' };

        function RetainedList({ name, register, anchorRef }: {
            name: string;
            register: (list: TimelineListHandle | null) => void;
            anchorRef: React.RefObject<AnchorHandle | null>;
        }) {
            const ref = React.useRef<HTMLDivElement>(null);
            React.useLayoutEffect(() => {
                const element = ref.current!.parentElement;
                if (!element) throw new Error('Missing retained list host');
                if (name === key) aNode = element;
                const hidden = () => {
                    for (let parent: HTMLElement | null = element; parent; parent = parent.parentElement) {
                        if (parent.style.display === 'none') return true;
                    }
                    return false;
                };
                Object.defineProperties(element, {
                    scrollHeight: { configurable: true, value: 2000 },
                    clientHeight: { configurable: true, value: 500 },
                });
                element.getBoundingClientRect = () => new dom.DOMRect(0, 0, 800, hidden() ? 0 : 500);
                element.firstElementChild!.getBoundingClientRect = () => hidden()
                    ? new dom.DOMRect()
                    : new dom.DOMRect(0, 700 - element.scrollTop, 800, 1000);
                const handle: AnchorHandle = {
                    alignViewportAnchor: (anchor) => {
                        alignments.push(anchor);
                        element.scrollTop = 700 - anchor.offsetTop;
                        return 'aligned';
                    },
                };
                anchorRef.current = handle;
                register({
                    getScrollableNode: () => element,
                    getState: () => ({
                        data: [], scroll: element.scrollTop, scrollLength: 500, contentLength: 2000, contentTop: 0,
                        positionAtIndex: () => undefined, sizeAtIndex: () => undefined,
                    }),
                    scrollToEnd: () => { element.scrollTop = 1500; },
                    scrollToOffset: () => {}, scrollToIndex: () => {},
                });
                return () => {
                    if (anchorRef.current === handle) anchorRef.current = null;
                };
            }, [name, register, anchorRef]);
            // Retained lists can unregister after Activity has hidden their
            // host. Keep the detach on that lifecycle edge in this fixture.
            React.useEffect(() => () => register(null), [register]);
            return <div ref={ref} data-message-id="message" />;
        }
        function RetainedHarness({ name }: { name: string }) {
            const anchorRef = React.useRef<AnchorHandle | null>(null);
            scroll = useChatTimelineScroll({
                currentSessionId: name, currentSessionKey: name, composerOverlayHeight: 0,
                messageListRef: anchorRef, sessionIsWorking: false,
            });
            const { registerList, captureOutgoingPosition } = scroll;
            const register = React.useCallback((list: TimelineListHandle | null) => registerList(list, name), [registerList, name]);
            return <KeepAlive cacheKey={name} capacity={4} onBeforeHide={captureOutgoingPosition}>
                <div><RetainedList name={name} register={register} anchorRef={anchorRef} /></div>
            </KeepAlive>;
        }
        const select = (name: string) => act(async () => root.render(<RetainedHarness name={name} />));
        await select(key);
        await frame();
        // Finish any entry alignment before the reader changes position.
        for (let index = 0; index < 35; index += 1) await frame();
        const outgoing = aNode!;
        act(() => outgoing.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 })));
        outgoing.scrollTop = leaving === 'end' ? 1500 : 730;
        if (leaving === 'end') {
            act(() => scroll.onIsAtEndChange(true));
            await frame();
        }
        alignments.length = 0;
        await select(`${key}-B`);
        expect(outgoing.style.display).toBe('none');
        expect(readSessionScrollPosition(key)).toEqual(leaving === 'end' ? null : { messageId: 'message', offsetTop: -30 });
        outgoing.scrollTop = 0;
        await select(key);
        await frame();
        expect(aNode).toBe(outgoing);
        expect(outgoing.scrollTop).toBe(leaving === 'end' ? 1500 : 730);
        if (leaving !== 'end') expect(alignments.at(-1)).toEqual({ messageId: 'message', offsetTop: -30 });
    });
}

test('clears return-to-end reassert timers across a hidden interval', async () => {
    await render('visible'); await frame();
    act(() => scroll.goToBottom());
    const before = writes;
    await render('hidden');
    await new Promise((resolve) => setTimeout(resolve, 0));
    await render('visible'); await frame();
    node.scrollTop = 100;
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 850)); });
    expect(writes).toBe(before);
    act(() => scroll.goToBottom());
    node.scrollTop = 100;
    expect(writes).toBe(before + 1);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 850)); });
    expect(writes).toBe(before + 4);
});

test('a quote reveal leaves the hold of a message link alone, and a search step ends it', async () => {
    await render('visible'); await frame();
    alignAnchor = () => { node.scrollTop = 200; return 'aligned'; };
    act(() => requestMessageFocus('session', 'linked-message'));
    await frame();
    dispatchNavigationRelease(node);
    node.scrollTop = 900;
    await frame();
    expect(node.scrollTop).toBe(200);
    act(() => scroll.takeViewport());
    node.scrollTop = 900;
    for (let i = 0; i < 5; i++) await frame();
    expect(node.scrollTop).toBe(900);
});

test('does not start a history search from a linked-message check completed after cleanup', async () => {
    let complete!: (value: 'exists') => void;
    checkLinkedMessage = () => new Promise((resolve) => { complete = resolve; });
    await render('visible'); await frame();
    act(() => requestMessageFocus('session', 'old-message'));
    await render('hidden');
    await act(async () => complete('exists'));
    expect(loads).toBe(0);
    expect(missing).toBe(0);
});

test('a missing extension anchor opens the end while an ordinary message link reports the miss', async () => {
    checkLinkedMessage = async () => 'missing';
    await render('visible'); await frame();
    act(() => scroll.takeViewport());
    const before = writes;
    await act(async () => requestGuestSessionFocus('session', 'missing-message'));
    expect(writes).toBe(before + 1);
    expect(missing).toBe(0);

    await act(async () => requestMessageFocus('session', 'missing-message'));
    expect(writes).toBe(before + 1);
    expect(missing).toBe(1);
    expect(loads).toBe(0);
});

test('an unanchored extension open replaces an in-flight anchor', async () => {
    let complete!: (value: 'exists') => void;
    checkLinkedMessage = () => new Promise((resolve) => { complete = resolve; });
    await render('visible'); await frame();
    const before = writes;
    act(() => requestGuestSessionFocus('session', 'old-message'));
    act(() => requestGuestSessionFocus('session'));
    await act(async () => complete('exists'));
    expect(writes).toBe(before + 1);
    expect(loads).toBe(0);
    expect(missing).toBe(0);
});

// A waiting page whose block sits at content offsets `top` to 1800, below
// the 500 px viewport; scroll commands are recorded.
const waitingPage = (top = 1700) => {
    const block = document.createElement('div');
    block.dataset.waitingPage = 'page-1';
    node.append(block);
    Object.defineProperty(block, 'getBoundingClientRect', { value: () => ({ top: top - node.scrollTop, bottom: 1800 - node.scrollTop }) });
    const targets: number[] = [];
    Object.defineProperty(node, 'scrollTo', { value: (options: ScrollToOptions) => { targets.push(options.top ?? Number.NaN); } });
    return { block, targets };
};

test('brings a page waiting for an answer into view for a reader nothing released', async () => {
    await render('visible'); await frame();
    node.scrollTop = 300;
    const { block, targets } = waitingPage();
    act(() => dispatchPageWaiting(block));
    await frame();
    expect(targets).toEqual([1300]);
});

test('a return to the end ends the reveal of a page taller than the screen', async () => {
    await render('visible'); await frame();
    node.scrollTop = 300;
    const { block, targets } = waitingPage(1100);
    act(() => dispatchPageWaiting(block));
    await frame();
    expect(targets.length).toBe(1);
    act(() => scroll.goToBottom());
    act(() => dispatchPageWaiting(block));
    await frame();
    expect(targets.length).toBe(1);
});

test('the toast of a waiting page brings it to a reader who scrolled away, even if it came before', async () => {
    await render('visible'); await frame();
    node.scrollTop = 300;
    const { block, targets } = waitingPage();
    act(() => dispatchPageWaiting(block));
    await frame();
    expect(targets).toEqual([1300]);
    node.scrollTop = 300;
    act(() => { node.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 })); });
    await frame();

    act(() => revealWaitingPage('session'));
    await frame();

    expect(targets).toEqual([1300, 1300]);
});

test('the toast of a waiting page is not served to another session, and a later entry drops it', async () => {
    await render('visible'); await frame();
    node.scrollTop = 300;
    const { targets } = waitingPage();
    act(() => revealWaitingPage('other'));
    await frame();
    expect(targets).toEqual([]);
    expect(isWaitingPageRevealPending('other')).toBe(true);
    releaseWaitingPageRevealOutside('session');
    expect(isWaitingPageRevealPending('other')).toBe(false);
});

test('a question card named by its dock line comes into view, past a card above it', async () => {
    await render('visible'); await frame();
    node.scrollTop = 300;
    // Two waiting blocks at the end; the dock's line names the lower one.
    const { targets } = waitingPage(1100);
    const named = document.createElement('div');
    named.dataset.waitingPage = 'form-2';
    node.append(named);
    Object.defineProperty(named, 'getBoundingClientRect', { value: () => ({ top: 1500 - node.scrollTop, bottom: 1700 - node.scrollTop }) });
    act(() => revealWaitingPage('session', 'form-2'));
    await frame();
    // Whole, ending at the viewport's bottom (1700 - 500); the block above would aim at 1088.
    expect(targets).toEqual([1200]);
    expect(isWaitingPageRevealPending('session')).toBe(false);
});

test('leaves a reader who scrolled up away from a page waiting for an answer', async () => {
    await render('visible'); await frame();
    node.scrollTop = 300;
    act(() => { node.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 })); });
    const { block, targets } = waitingPage();
    act(() => dispatchPageWaiting(block));
    await frame();
    expect(targets).toEqual([]);
});

describe('Next on a waiting form\'s Tabs', () => {
    // The reader sits at the end, the bottom of a 700 px tab in a 500 px viewport.
    const atEndOfTallTab = async () => {
        await render('visible'); await frame();
        node.scrollTop = 1500;
        return waitingPage(1100);
    };

    test('brings the start of the next tab into view from the end of a tab taller than the screen', async () => {
        const { block, targets } = await atEndOfTallTab();
        act(() => dispatchTabStep(block));
        await frame();
        expect(targets).toEqual([1088]);
        expect(listOffsets).toEqual([1500]);
    });

    test('moves a reader who scrolled up', async () => {
        const { block, targets } = await atEndOfTallTab();
        act(() => { node.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 })); });
        act(() => dispatchTabStep(block));
        await frame();
        expect(targets).toEqual([1088]);
    });

    test('aims again as the list grows, until the reader scrolls', async () => {
        const { block, targets } = await atEndOfTallTab();
        act(() => dispatchTabStep(block));
        await frame();
        node.scrollTop = 1400;
        act(() => scroll.onTimelineDataChange());
        await frame();
        expect(targets).toEqual([1088, 1088]);
        act(() => { node.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 })); });
        act(() => scroll.onTimelineDataChange());
        await frame();
        expect(targets.length).toBe(2);
    });

    test('a height report from the page keeps the aim on the tab', async () => {
        const { block, targets } = await atEndOfTallTab();
        act(() => dispatchPageWaiting(block));
        await frame();
        const tabs = document.createElement('div');
        block.append(tabs);
        Object.defineProperty(tabs, 'getBoundingClientRect', { value: () => ({ top: 1250 - node.scrollTop, bottom: 1800 - node.scrollTop }) });
        act(() => dispatchTabStep(tabs));
        act(() => dispatchPageWaiting(block));
        await frame();
        expect(targets.at(-1)).toBe(1238);
    });
});

// The list reports a new total before it moves the viewport for rows above
// the reader that measured smaller; in between, the reader reads as on the end.
test('rows above a reader measuring smaller do not bring them back to the end', async () => {
    await render('visible'); await frame();
    node.scrollTop = 1300;
    act(() => { node.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 })); });
    expect(scroll.userOwnsScroll).toBe(true);
    await act(async () => {
        contentLength = 1700;
        scroll.onTimelineDataChange();
        node.scrollTop = 1000;
    });
    await frame();
    expect(scroll.userOwnsScroll).toBe(true);
});

test('content closing below a reader brings the end to them', async () => {
    await render('visible'); await frame();
    node.scrollTop = 1300;
    act(() => { node.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 })); });
    await act(async () => {
        contentLength = 1700;
        node.scrollTop = 1200;
        scroll.onTimelineDataChange();
    });
    await frame();
    expect(scroll.userOwnsScroll).toBe(false);
});

test('a check waiting for its frame sees the end a later gesture and closing row brought', async () => {
    await render('visible'); await frame();
    node.scrollTop = 1300;
    act(() => { node.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 })); });
    await act(async () => {
        contentLength = 1700;
        scroll.onTimelineDataChange();
        node.scrollTop = 1000;
    });
    act(() => { node.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 })); });
    await act(async () => {
        node.scrollTop = 1200;
        scroll.onTimelineDataChange();
    });
    await frame();
    expect(scroll.userOwnsScroll).toBe(false);
});

// A side column opening re-wraps the transcript at its new width at once; the
// list reports the taller content before the viewport is written to the end.
test('content growing as a side column opens leaves a reader on the end pinned', async () => {
    working = false;
    await render('visible'); await frame();
    node.scrollTop = 1500;
    let release = () => {};
    act(() => { release = holdLayoutAnimation(); });
    await act(async () => {
        contentLength = 3000;
        lastRowBottom = 3000;
        scroll.onTimelineDataChange();
    });
    expect(scroll.isPinned).toBe(true);
    release();
    await frame();
});

// A turn ending cuts its long answer into rows the list counts at estimated
// heights until measured; the list reports the end with screens still below.
test('an end the list reports mid-pass does not bring a released reader down', async () => {
    working = false;
    await render('visible'); await frame();
    node.scrollTop = 1300;
    act(() => { node.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 })); });
    await act(async () => {
        contentLength = 1800;
        scroll.onIsAtEndChange(true);
        contentLength = 2000;
    });
    await frame();
    expect(scroll.userOwnsScroll).toBe(true);
});

test('a released reader who scrolls to the end is followed again', async () => {
    await render('visible'); await frame();
    node.scrollTop = 1300;
    act(() => { node.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 })); });
    await act(async () => {
        node.scrollTop = 1500;
        scroll.onIsAtEndChange(true);
    });
    await frame();
    expect(scroll.userOwnsScroll).toBe(false);
});

test('while the turn runs, a reader who scrolls back to the end is followed at once', async () => {
    await render('visible'); await frame();
    node.scrollTop = 1300;
    act(() => { node.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 })); });
    await act(async () => {
        node.scrollTop = 1500;
        scroll.onIsAtEndChange(true);
        contentLength = 2200;
    });
    expect(scroll.userOwnsScroll).toBe(false);
});

// The hook installs its landing check from effects that need these observers;
// the stub hands the content-growth callback back to the test.
const stubObservers = () => {
    let grew: (() => void) | null = null;
    class StubObserver {
        constructor(callback?: () => void) { if (callback) grew = callback; }
        observe() {}
        disconnect() {}
    }
    Object.defineProperty(globalThis, 'MutationObserver', { configurable: true, writable: true, value: StubObserver });
    Object.defineProperty(globalThis, 'ResizeObserver', { configurable: true, writable: true, value: StubObserver });
    return () => grew;
};

// The stop's glide moves on frame time; a clock that advances one 50 ms step
// per frame makes each frame move it visibly.
const steppedClock = () => {
    let time = performance.now();
    const spy = spyOn(performance, 'now').mockImplementation(() => time);
    return {
        frame: async () => { time += 50; await frame(); },
        restore: () => spy.mockRestore(),
    };
};

// A waiting page revealed after the stop has put the reader on the question.
// The stop's pending landing used to re-aim at the reply's start on the next
// growth and pull the question back below the fold.
test('a waiting page revealed after a stop keeps the question in view as the list grows', async () => {
    const mutation = stubObservers();
    const reply = document.createElement('div');
    reply.dataset.streamingReply = '';
    node.append(reply);
    Object.defineProperty(reply, 'getBoundingClientRect', {
        value: () => ({ top: 300 - node.scrollTop, bottom: 1500 - node.scrollTop, height: 1200 }),
    });
    await render('visible'); await frame();
    node.scrollTop = 0;
    act(() => scroll.onTimelineDataChange());
    await frame();
    // The stop released the follow and armed its landing on the reply's start.
    expect(scroll.userOwnsScroll).toBe(true);

    const { block, targets } = waitingPage();
    act(() => dispatchPageWaiting(block));
    await frame();
    expect(targets).toEqual([1300]);
    // Where the reveal put the reader, below the reply's start at 284.
    node.scrollTop = 1300;

    act(() => mutation()?.());
    await frame();
    expect(node.scrollTop).toBe(1300);
});

// A waiting question already in view while the stop's landing is pending
// needs no scroll, but the reveal still owns the viewport: the old stop must
// not carry the question out of view as the list grows.
test('an already visible waiting page during a pending stop stays in view as the list grows', async () => {
    const mutation = stubObservers();
    const clock = steppedClock();
    try {
        const reply = document.createElement('div');
        reply.dataset.streamingReply = '';
        node.append(reply);
        Object.defineProperty(reply, 'getBoundingClientRect', {
            value: () => ({ top: 300 - node.scrollTop, bottom: 1500 - node.scrollTop, height: 1200 }),
        });
        await render('visible'); await clock.frame();
        node.scrollTop = 0;
        act(() => scroll.onTimelineDataChange());
        await clock.frame();
        expect(scroll.userOwnsScroll).toBe(true);
        await clock.frame();
        const scrollAtReveal = node.scrollTop;
        expect(scrollAtReveal).toBeLessThan(284);

        const page = { top: scrollAtReveal + 200, bottom: scrollAtReveal + 480 };
        const block = document.createElement('div');
        block.dataset.waitingPage = 'page-1';
        node.append(block);
        Object.defineProperty(block, 'getBoundingClientRect', {
            value: () => ({ top: page.top - node.scrollTop, bottom: page.bottom - node.scrollTop }),
        });
        const targets: number[] = [];
        Object.defineProperty(node, 'scrollTo', { value: (options: ScrollToOptions) => { targets.push(options.top ?? Number.NaN); } });
        act(() => dispatchPageWaiting(block));
        await clock.frame();
        expect(targets).toEqual([]);

        act(() => mutation()?.());
        for (let i = 0; i < 5; i += 1) await clock.frame();
        expect(node.scrollTop).toBeLessThanOrEqual(page.top - 12);
        expect(node.scrollTop + 500).toBeGreaterThanOrEqual(page.bottom);
    } finally {
        clock.restore();
    }
});

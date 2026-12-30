import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { useChatTimelineScroll, type TimelineListHandle } from './useChatTimelineScroll';
import { peekMessageFocus, readMessageFocusInFlight, requestGuestSessionFocus, requestMessageFocus, releaseMessageFocusOutside } from '@/lib/router/messageFocus';
import { dispatchNavigationRelease, dispatchPageWaiting, dispatchTabStep } from '@/components/chat/lib/scroll/timelineScrollIntent';
import { isWaitingPageRevealPending, releaseWaitingPageRevealOutside, revealWaitingPage } from '@/sync/request-reveal';
import { KeepAlive } from '@/components/ui/KeepAlive';
import { readSessionScrollPosition, rememberSessionScrollPosition } from '@/components/chat/lib/scroll/sessionScrollMemory';
import type { MessageViewportAnchor } from '@/components/chat/lib/scroll/messageViewportAnchor';
import { markShownPlace } from '@/components/chat/lib/scroll/placeOnEntry';
import { holdLayoutAnimation } from '@/lib/layoutAnimation';

let root: Root;
let node: HTMLDivElement;
let scroll: ReturnType<typeof useChatTimelineScroll>;
let frames: Map<number, FrameRequestCallback>;
let subscribers: Set<() => void>;
let writes: number;
let listOffsets: number[];
let loads: number;
let missing: number;
let offeredHidden: boolean[];
let sessionId: string;
let pinnedColumn: boolean;
let checkLinkedMessage: (() => Promise<'exists' | 'missing'>) | undefined;
let loadLinkedHistory: NonNullable<Parameters<typeof useChatTimelineScroll>[0]['loadHistoryUntilMessage']>;
let contentLength: number;
let lastRowBottom: number | null;
let working: boolean;
let unread: boolean;
let dom: Window;
let alignAnchor: (anchor: MessageViewportAnchor) => 'aligned' | 'moved' | 'missing';
const descriptors = new Map<string, PropertyDescriptor | undefined>();

function Harness() {
    scroll = useChatTimelineScroll({
        currentSessionId: sessionId, currentSessionKey: `runtime\n/repo\n${sessionId}`, composerOverlayHeight: 0, pinned: pinnedColumn,
        messageListRef: { current: { alignViewportAnchor: (anchor) => alignAnchor(anchor), unreadReplyStart: () => (unread ? { anchor: { messageId: 'reply' }, index: 0 } : null) } }, sessionIsWorking: working,
        checkLinkedMessage,
        loadHistoryUntilMessage: (messageId, options) => {
            loads += 1;
            return loadLinkedHistory(messageId, options);
        },
        onLinkedMessageMissing: (_messageId, showHidden) => {
            missing += 1;
            offeredHidden.push(showHidden);
        },
    });
    const { registerList } = scroll;
    React.useLayoutEffect(() => {
        const list: TimelineListHandle = {
            getScrollableNode: () => node,
            getState: () => ({
                data: lastRowBottom === null ? [] : [0], scroll: node.scrollTop, scrollLength: 500, contentLength,
                positionAtIndex: () => (lastRowBottom === null ? undefined : 0), sizeAtIndex: () => lastRowBottom ?? undefined,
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
    frames = new Map(); subscribers = new Set(); writes = 0; listOffsets = []; loads = 0; missing = 0; offeredHidden = []; sessionId = 'session'; pinnedColumn = false; checkLinkedMessage = undefined; contentLength = 2000; lastRowBottom = null; working = true; unread = false; alignAnchor = () => 'missing';
    loadLinkedHistory = async () => false;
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
    Object.defineProperties(node, { scrollHeight: { configurable: true, value: 2000 }, clientHeight: { value: 500 } });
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

test('growth while following pins the end in the same call, before and after an effect reconnect', async () => {
    await render('visible'); await frame();
    node.scrollTop = 100;
    act(() => scroll.onTimelineDataChange());
    expect(node.scrollTop).toBe(1500);
    expect(frames.size).toBe(0);
    await render('hidden');
    expect(subscribers.size).toBe(0);
    await render('visible'); await frame();
    expect(subscribers.size).toBe(1);
    node.scrollTop = 100;
    act(() => scroll.onTimelineDataChange());
    expect(node.scrollTop).toBe(1500);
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
                        data: [], scroll: element.scrollTop, scrollLength: 500, contentLength: 2000,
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

test('an explicit scroll to the bottom ends an unfinished message alignment', async () => {
    await render('visible'); await frame();
    const alignments: number[] = [];
    alignAnchor = () => {
        alignments.push(node.scrollTop);
        node.scrollTop = 200;
        return 'aligned';
    };
    act(() => requestMessageFocus('session', 'linked-message'));
    expect(node.scrollTop).toBe(200);

    act(() => scroll.goToBottom('instant', { takeViewport: true }));
    node.scrollTop = 1500;
    await frame();
    expect(alignments).toHaveLength(1);
});

test('keeping the end pinned during a prepend leaves an older message link in flight', async () => {
    let finishPrepend!: () => void;
    const prepended = new Promise<void>((resolve) => { finishPrepend = resolve; });
    loadLinkedHistory = async (_messageId, { shouldContinue }) => {
        await prepended;
        if (!shouldContinue?.()) return false;
        alignAnchor = () => { node.scrollTop = 200; return 'aligned'; };
        return true;
    };
    await render('visible'); await frame();
    await act(async () => requestMessageFocus('session', 'old-message'));
    expect(loads).toBe(1);

    act(() => scroll.goToBottom('instant'));
    await act(async () => finishPrepend());
    expect(node.scrollTop).toBe(200);
});

test('a return-to-end reassert writes nothing once the follow holds the end', async () => {
    await render('visible'); await frame();
    const reasserts: Array<() => void> = [];
    const originalSetTimeout = globalThis.setTimeout;
    const timeout = spyOn(globalThis, 'setTimeout').mockImplementation(Object.assign((...parameters: Parameters<typeof setTimeout>) => {
        const [callback, delay, ...args] = parameters;
        if (delay === 150 || delay === 400 || delay === 800) {
            reasserts.push(() => callback(...args));
            return originalSetTimeout(() => {}, 60_000);
        }
        return originalSetTimeout(callback, delay, ...args);
    }, originalSetTimeout));
    act(() => scroll.goToBottom());
    timeout.mockRestore();
    expect(reasserts).toHaveLength(3);
    node.scrollTop = 100;
    act(() => scroll.onTimelineDataChange());
    expect(node.scrollTop).toBe(1500);
    const before = writes;
    act(() => { for (const reassert of reasserts) reassert(); });
    expect(writes).toBe(before);
});

test('a message link opened while the follow holds the end keeps the reader on the message', async () => {
    await render('visible'); await frame();
    node.scrollTop = 100;
    act(() => scroll.onTimelineDataChange());
    expect(node.scrollTop).toBe(1500);
    alignAnchor = () => { node.scrollTop = 200; return 'aligned'; };
    act(() => requestMessageFocus('session', 'linked-message'));
    for (let i = 0; i < 60; i++) await frame();
    expect(node.scrollTop).toBe(200);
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

test('a message the server has and the transcript never draws is offered to the hidden view only when the link asked for it', async () => {
    checkLinkedMessage = async () => 'exists';
    loadLinkedHistory = async () => false;
    await render('visible'); await frame();
    await act(async () => requestMessageFocus('session', 'hidden-by-the-view', true));
    expect(offeredHidden).toEqual([true]);
    await act(async () => requestMessageFocus('session', 'hidden-by-the-view'));
    expect(offeredHidden).toEqual([true, false]);

    checkLinkedMessage = async () => 'missing';
    await render('visible'); await frame();
    await act(async () => requestMessageFocus('session', 'gone', true));
    expect(offeredHidden).toEqual([true, false, false]);
});

test('a side chat finds the message an extension opened it at in older history', async () => {
    pinnedColumn = true;
    let loaded = false;
    checkLinkedMessage = async () => 'exists';
    loadLinkedHistory = async (_messageId, options) => { loaded = options?.shouldContinue?.() !== false; return loaded; };
    alignAnchor = () => (loaded ? 'aligned' : 'missing');
    await render('visible'); await frame();
    await act(async () => requestGuestSessionFocus('session', 'old-message'));
    expect(loads).toBe(0);
    await act(async () => requestGuestSessionFocus('session', 'old-message', 'side'));
    expect(loads).toBe(1);
    expect(loaded).toBe(true);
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

test('a message whose row never comes into place clears the jump and reports it', async () => {
    await render('visible'); await frame();
    let seen = 0;
    alignAnchor = () => (seen++ === 0 ? 'moved' : 'missing');
    act(() => requestMessageFocus('session', 'lost-message'));
    expect(readMessageFocusInFlight('session')).toBe('lost-message');
    for (let i = 0; i < 179; i++) await frame();
    expect(missing).toBe(0);
    await frame();
    expect(missing).toBe(1);
    expect(peekMessageFocus('session')).toBeNull();
    expect(readMessageFocusInFlight('session')).toBeNull();
});

test('a row that is gone for a moment while the list takes new rows does not end the jump', async () => {
    await render('visible'); await frame();
    const results: ('aligned' | 'moved' | 'missing')[] = ['moved', 'missing', 'missing'];
    let step = 0;
    alignAnchor = () => {
        const result = results[step++] ?? 'aligned';
        if (result === 'aligned') node.scrollTop = 200;
        return result;
    };
    act(() => requestMessageFocus('session', 'old-message'));
    for (let i = 0; i < 6; i++) await frame();
    expect(node.scrollTop).toBe(200);
    expect(readMessageFocusInFlight('session')).toBeNull();
    expect(missing).toBe(0);
});

test('a message found in the history but absent from the list reports the failure', async () => {
    loadLinkedHistory = async () => true;
    await render('visible'); await frame();
    await act(async () => requestMessageFocus('session', 'old-message'));
    expect(missing).toBe(1);
    expect(peekMessageFocus('session')).toBeNull();
});

test('sending a message ends a jump that is still loading history, without a failure notice', async () => {
    loadLinkedHistory = () => new Promise(() => undefined);
    await render('visible'); await frame();
    await act(async () => requestMessageFocus('session', 'old-message'));
    expect(readMessageFocusInFlight('session')).toBe('old-message');
    act(() => scroll.scrollToBottomOnSend());
    expect(readMessageFocusInFlight('session')).toBeNull();
    expect(missing).toBe(0);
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

test('a question form in the chat taller than the screen shows its end, where Submit and Cancel are, above the composer', async () => {
    await render('visible'); await frame();
    node.scrollTop = 300;
    const { block, targets } = waitingPage(1100);
    // In the chat a form sits in the list footer, above the 100 px spacer the composer covers.
    const footer = document.createElement('div');
    footer.dataset.listRow = 'footer';
    const tailReserve = document.createElement('div');
    tailReserve.dataset.tailReserve = '';
    Object.defineProperty(tailReserve, 'getBoundingClientRect', { value: () => ({ height: 100 }) });
    node.append(footer);
    footer.append(block, tailReserve);
    act(() => dispatchPageWaiting(block));
    await frame();
    // The form's bottom (1800) ends 100 px above the viewport's bottom; its top would aim at 1088.
    expect(targets).toEqual([1400]);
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

test('a chat opened after one the reader had scrolled up in is held at its end', async () => {
    working = false;
    await render('visible'); await frame();
    node.scrollTop = 600;
    act(() => { node.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 })); });
    expect([scroll.isPinned, scroll.userOwnsScroll]).toEqual([false, true]);

    sessionId = 'another';
    await render('visible'); await frame();
    expect([scroll.isPinned, scroll.userOwnsScroll]).toEqual([true, false]);
});

test('a reply that ends right after a press leaves the chat at the end it was shown at; a later entry opens the reply at its start', async () => {
    const aligned: string[] = [];
    alignAnchor = ({ messageId }) => { aligned.push(messageId); return 'aligned'; };
    working = false; unread = true; lastRowBottom = 2000;
    node.scrollTop = 1500;
    markShownPlace(node);
    await render('visible'); await frame();
    act(() => scroll.onTimelineDataChange());
    expect({ aligned, scrollTop: node.scrollTop }).toEqual({ aligned: [], scrollTop: 1500 });

    sessionId = 'another';
    await render('visible'); await frame();
    expect(aligned).toContain('reply');
});

test('a reply that ends right after a press leaves the reader on the message the chat was shown at', async () => {
    const aligned: string[] = [];
    alignAnchor = ({ messageId }) => { aligned.push(messageId); return 'aligned'; };
    working = false; unread = true; lastRowBottom = 2000;
    const message = document.createElement('div');
    message.dataset.messageId = 'reading';
    message.getBoundingClientRect = () => new dom.DOMRect(0, 10, 100, 400);
    node.append(message);
    node.scrollTop = 600;
    markShownPlace(node);
    await render('visible'); await frame();
    act(() => scroll.onTimelineDataChange());
    expect([...new Set(aligned)]).toEqual(['reading']);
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

// The hook pins from effects that need these observers; the stub hands the
// content-growth callback back to the test.
const stubObservers = () => {
    let grew: (() => void) | null = null;
    class StubObserver {
        constructor(private callback: () => void) {}
        observe(target: Element) { if (target === node.firstElementChild) grew = this.callback; }
        disconnect() {}
    }
    Object.defineProperty(globalThis, 'MutationObserver', { configurable: true, writable: true, value: StubObserver });
    Object.defineProperty(globalThis, 'ResizeObserver', { configurable: true, writable: true, value: StubObserver });
    return () => {
        if (!grew) throw new Error('The timeline did not observe its content');
        contentLength += 300;
        grew();
    };
};

test('a chat the closing sidebar re-wrapped before its animation began stays on its end', async () => {
    working = false;
    const grow = stubObservers();
    node.append(document.createElement('div'));
    Object.defineProperty(node, 'scrollHeight', { get: () => contentLength });
    await render('visible'); await frame();
    act(grow);
    expect(node.scrollTop).toBe(1800);
    let release = () => {};
    contentLength += 46;
    act(() => { release = holdLayoutAnimation(); });
    act(grow);
    expect(node.scrollTop).toBe(contentLength - 500);
    act(release);
    await frame();
    expect(node.scrollTop).toBe(contentLength - 500);
});

const streamTallReply = async () => {
    const content = document.createElement('div');
    node.append(content);
    Object.defineProperty(node, 'scrollHeight', { get: () => contentLength });
    contentLength = 500;
    await render('visible'); await frame();
    contentLength = 2000;
    const reply = document.createElement('div');
    reply.dataset.streamingReply = '';
    content.append(reply);
    // 1,200 px tall: its start sits 16 px above its top, and it outgrows the
    // 500 px viewport.
    Object.defineProperty(reply, 'getBoundingClientRect', {
        value: () => ({ top: 300 - node.scrollTop, bottom: 1500 - node.scrollTop, height: 1200 }),
    });
};

test('the follow stops at the start of a reply taller than the screen, and growth does not move the reader', async () => {
    const mutation = stubObservers();
    await streamTallReply();
    node.scrollTop = 0;
    act(() => scroll.onTimelineDataChange());
    expect(node.scrollTop).toBe(284);
    expect(scroll.userOwnsScroll).toBe(true);

    act(mutation);
    await frame();
    expect(node.scrollTop).toBe(284);
});

test('a reply whose start was already above the viewport does not stop the follow', async () => {
    await streamTallReply();
    node.scrollTop = 600;
    act(() => scroll.onTimelineDataChange());
    expect(node.scrollTop).toBe(1500);
    expect(scroll.userOwnsScroll).toBe(false);
});

test('a waiting page revealed after a stop keeps the question in view as the list grows', async () => {
    const mutation = stubObservers();
    await streamTallReply();
    node.scrollTop = 0;
    act(() => scroll.onTimelineDataChange());
    // The stop released the follow at the reply's start.
    expect(scroll.userOwnsScroll).toBe(true);

    const { block, targets } = waitingPage();
    act(() => dispatchPageWaiting(block));
    await frame();
    expect(targets).toEqual([1300]);
    // Where the reveal put the reader, below the reply's start at 284.
    node.scrollTop = 1300;

    act(mutation);
    await frame();
    expect(node.scrollTop).toBe(1300);
});

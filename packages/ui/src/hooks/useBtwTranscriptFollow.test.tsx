import React, { act } from 'react';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import type { TimelineListHandle } from '@/hooks/useChatTimelineScroll';
import { dispatchFrameScroll, dispatchRowExpand } from '@/components/chat/lib/scroll/timelineScrollIntent';
import { useBtwTranscriptFollow } from './useBtwTranscriptFollow';

const VIEWPORT = 200;

let happyWindow: Window;
let previous: Array<readonly [string, PropertyDescriptor | undefined]>;
let root: Root;

beforeEach(() => {
    happyWindow = new Window({ url: 'http://localhost' });
    const globals = {
        window: happyWindow,
        document: happyWindow.document,
        Node: happyWindow.Node,
        Element: happyWindow.Element,
        HTMLElement: happyWindow.HTMLElement,
        Event: happyWindow.Event,
        CustomEvent: happyWindow.CustomEvent,
        IS_REACT_ACT_ENVIRONMENT: true,
    };
    previous = Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
    for (const [name, value] of Object.entries(globals)) {
        Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }
    root = createRoot(document.createElement('div'));
});

afterEach(async () => {
    await act(async () => { root.unmount(); });
    await happyWindow.happyDOM.abort();
    for (const [name, descriptor] of previous) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
    }
});

/** A scroller with a settable content height and a list handle that reports its growth the way the engine does. */
const createTranscript = () => {
    const scroller = document.createElement('div');
    document.body.appendChild(scroller);
    const row = document.createElement('div');
    scroller.appendChild(row);
    let contentHeight = VIEWPORT;
    let top = 0;
    Object.defineProperties(scroller, {
        clientHeight: { configurable: true, get: () => VIEWPORT },
        scrollHeight: { configurable: true, get: () => contentHeight },
        scrollTop: {
            configurable: true,
            get: () => top,
            set: (value: number) => { top = Math.max(0, Math.min(value, contentHeight - VIEWPORT)); },
        },
    });
    const listeners = new Set<(value: number) => void>();
    const calls: string[] = [];
    const list: TimelineListHandle = {
        getState: () => ({
            data: [],
            scroll: top,
            scrollLength: VIEWPORT,
            contentLength: contentHeight,
            positionAtIndex: () => undefined,
            sizeAtIndex: () => undefined,
            listen: (_type, callback) => {
                listeners.add(callback);
                return () => { listeners.delete(callback); };
            },
        }),
        getScrollableNode: () => scroller,
        releaseEnd: () => { calls.push('release'); },
        resumeEnd: () => { calls.push('resume'); },
        scrollToEnd: () => { scroller.scrollTop = contentHeight; },
        scrollToOffset: ({ offset }) => { calls.push(`offset:${offset}`); scroller.scrollTop = offset; },
        scrollToIndex: () => false,
    };
    return {
        scroller,
        row,
        list,
        calls,
        /** Content grows without a scroll event, as streamed text or a footer card does. */
        grow: (by: number) => {
            contentHeight += by;
            for (const listener of listeners) listener(contentHeight);
        },
        shrink: (by: number) => {
            contentHeight -= by;
            for (const listener of listeners) listener(contentHeight);
        },
        /** The reader scrolls; the browser fires the scroll event. */
        scrollTo: (value: number) => {
            scroller.scrollTop = value;
            scroller.dispatchEvent(new Event('scroll'));
        },
        end: () => contentHeight - VIEWPORT,
    };
};

const mount = async (list: TimelineListHandle) => {
    let state: ReturnType<typeof useBtwTranscriptFollow> | null = null;
    const Harness = () => {
        const follow = useBtwTranscriptFollow();
        state = follow;
        const { registerList } = follow;
        // MessageList registers its list once its scroller mounts.
        React.useLayoutEffect(() => {
            registerList(list);
            return () => registerList(null);
        }, [registerList]);
        return null;
    };
    await act(async () => { root.render(<Harness />); });
    return () => {
        if (!state) throw new Error('The harness did not render');
        return state;
    };
};

test('a growing answer is followed while the reader stays at the end', async () => {
    const transcript = createTranscript();
    const current = await mount(transcript.list);

    await act(async () => { transcript.grow(300); });
    expect(transcript.scroller.scrollTop).toBe(transcript.end());

    await act(async () => { transcript.grow(120); });
    expect(transcript.scroller.scrollTop).toBe(transcript.end());
    expect(current().endPinningReleased).toBe(false);
    expect(transcript.calls).toEqual([]);
});

test('growth never releases following without a reader gesture', async () => {
    const transcript = createTranscript();
    const current = await mount(transcript.list);

    for (let step = 0; step < 5; step += 1) {
        await act(async () => { transcript.grow(400); });
        await act(async () => { transcript.scroller.dispatchEvent(new Event('scroll')); });
    }
    expect(transcript.scroller.scrollTop).toBe(transcript.end());
    expect(current().endPinningReleased).toBe(false);
});

test('scrolling away keeps the reader in place, and returning to the end resumes following', async () => {
    const transcript = createTranscript();
    const current = await mount(transcript.list);
    await act(async () => { transcript.grow(600); });

    await act(async () => { transcript.scrollTo(transcript.end() - 150); });
    expect(current().endPinningReleased).toBe(true);
    expect(transcript.calls).toEqual(['release']);

    const kept = transcript.scroller.scrollTop;
    await act(async () => { transcript.grow(250); });
    expect(transcript.scroller.scrollTop).toBe(kept);

    await act(async () => { transcript.scrollTo(transcript.end()); });
    expect(current().endPinningReleased).toBe(false);
    expect(transcript.calls).toEqual(['release', 'resume']);

    await act(async () => { transcript.grow(90); });
    expect(transcript.scroller.scrollTop).toBe(transcript.end());
});

test('opening a row in an overflowing panel keeps the reader where they opened it', async () => {
    const transcript = createTranscript();
    const current = await mount(transcript.list);
    await act(async () => { transcript.grow(600); });

    await act(async () => { dispatchRowExpand(transcript.row); });
    expect(current().endPinningReleased).toBe(true);

    expect(transcript.calls).toContain('offset:600');
    const kept = transcript.scroller.scrollTop;
    await act(async () => { transcript.grow(300); });
    expect(transcript.scroller.scrollTop).toBe(kept);
});

test('closing an opened row at the end resumes following', async () => {
    const transcript = createTranscript();
    const current = await mount(transcript.list);
    await act(async () => { transcript.grow(600); });

    await act(async () => { dispatchRowExpand(transcript.row); });
    await act(async () => { transcript.grow(200); });
    await act(async () => { current().onTimelineDataChange(); });
    await act(async () => { transcript.shrink(200); });
    await act(async () => { current().onTimelineDataChange(); });
    expect(current().endPinningReleased).toBe(false);

    await act(async () => { transcript.grow(100); });
    expect(transcript.scroller.scrollTop).toBe(transcript.end());
});

test('a page frame scrolled up releases following, and a downward frame scroll at the end keeps it', async () => {
    const transcript = createTranscript();
    const current = await mount(transcript.list);
    await act(async () => { transcript.grow(600); });

    await act(async () => { dispatchFrameScroll(transcript.row, 'down'); });
    expect(current().endPinningReleased).toBe(false);

    await act(async () => { dispatchFrameScroll(transcript.row, 'up'); });
    expect(current().endPinningReleased).toBe(true);

    const kept = transcript.scroller.scrollTop;
    await act(async () => { transcript.grow(300); });
    expect(transcript.scroller.scrollTop).toBe(kept);
});

test('sending a message brings a reader who scrolled away back to the end and resumes following', async () => {
    const transcript = createTranscript();
    const current = await mount(transcript.list);
    await act(async () => { transcript.grow(600); });
    await act(async () => { transcript.scrollTo(transcript.end() - 150); });
    expect(current().endPinningReleased).toBe(true);

    await act(async () => { current().scrollToBottomOnSend(); });
    expect(transcript.scroller.scrollTop).toBe(transcript.end());
    expect(current().endPinningReleased).toBe(false);
    expect(transcript.calls).toEqual(['release', 'resume']);

    await act(async () => { transcript.grow(120); });
    expect(transcript.scroller.scrollTop).toBe(transcript.end());
});

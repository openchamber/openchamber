import { afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';

import type { TimelineListHandle } from '@/hooks/useChatTimelineScroll';
import { useMessageListHandle } from './useMessageListHandle';
import type { UnreadReplyRow } from '../lib/turns/timelineRows';
import type { MessageListHandle } from './types';

let root: Root;
let dom: Window;
let container: HTMLDivElement;
let row: HTMLDivElement;
let handle: MessageListHandle | null;
let expanded: string[];
let unreadRow: UnreadReplyRow | null;
const descriptors = new Map<string, PropertyDescriptor | undefined>();

const indexes = {
    messageIndexMap: new Map<string, number>(),
    turnIndexMap: new Map<string, number>(),
    rowIndexByKey: new Map<string, number>([['line:u', 0]]),
    foldKeysByMessageId: new Map<string, string[]>(),
    turnByAssistantMessageId: new Map<string, string>(),
};

function Harness() {
    const ref = React.useRef<MessageListHandle | null>(null);
    const list = React.useMemo<TimelineListHandle>(() => ({
        getScrollableNode: () => container,
        getState: () => ({
            data: [{}], scroll: container.scrollTop, scrollLength: 500, contentLength: 1000, contentTop: 0,
            positionAtIndex: () => 0, sizeAtIndex: () => 40,
        }),
        scrollToEnd: () => {},
        scrollToOffset: () => {},
        scrollToIndex: () => {},
    }), []);
    useMessageListHandle(ref, {
        sessionKey: 'session',
        listRef: { current: list },
        rows: [{}],
        indexes,
        expandTurnActivity: (turnId) => { expanded.push(turnId); return true; },
        unreadEntry: unreadRow,
    });
    React.useLayoutEffect(() => { handle = ref.current; });
    return null;
}

beforeEach(async () => {
    dom = new Window({ url: 'https://app.test' });
    const request = (_callback: FrameRequestCallback) => 1;
    const cancel = () => {};
    Object.assign(dom, { requestAnimationFrame: request, cancelAnimationFrame: cancel });
    const globals = {
        window: dom,
        document: dom.document,
        HTMLElement: dom.HTMLElement,
        Element: dom.Element,
        getComputedStyle: dom.getComputedStyle.bind(dom),
        requestAnimationFrame: request,
        cancelAnimationFrame: cancel,
        CSS: { escape: (value: string) => value },
        IS_REACT_ACT_ENVIRONMENT: true,
    };
    for (const [name, value] of Object.entries(globals)) {
        descriptors.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
        Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }
    handle = null;
    expanded = [];
    unreadRow = null;
    container = document.createElement('div');
    row = document.createElement('div');
    row.setAttribute('data-row-key', 'line:u');
    container.append(row);
    document.body.append(container);
    Object.defineProperty(container, 'scrollTop', { configurable: true, writable: true, value: 0 });
    container.getBoundingClientRect = () => new dom.DOMRect(0, 0, 800, 500);
    row.getBoundingClientRect = () => new dom.DOMRect(0, 100 - container.scrollTop, 800, 40);
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root.render(<Harness />));
});

afterEach(async () => {
    await act(async () => root.unmount());
    for (const [name, descriptor] of descriptors) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
    }
    descriptors.clear();
    await dom.happyDOM.close();
});

test('a row anchor aligns the row without opening its turn', () => {
    expect(handle).not.toBeNull();
    expect(handle!.alignViewportAnchor({ messageId: 'a1', rowKey: 'line:u', offsetTop: 12 })).toBe('moved');
    expect(container.scrollTop).toBe(88);
    expect(handle!.alignViewportAnchor({ messageId: 'a1', rowKey: 'line:u', offsetTop: 12 })).toBe('aligned');
    expect(expanded).toEqual([]);
});

test('names the first unread row with its list index, and nothing when that row has none', async () => {
    unreadRow = { rowKey: 'line:u', messageId: 'a1' };
    await act(async () => root.render(<Harness />));
    expect(handle!.entryUnread()).toEqual({ rowKey: 'line:u', messageId: 'a1', index: 0 });
    unreadRow = { rowKey: 'missing', messageId: 'a1' };
    await act(async () => root.render(<Harness />));
    expect(handle!.entryUnread()).toBeNull();
});

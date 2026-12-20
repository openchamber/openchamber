import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { captureMessageViewportAnchor, takeLateUnreadTarget, unreadStartTarget } from './messageViewportAnchor';

type Box = { top: number; height: number };

const originalGlobals = {
    window: globalThis.window,
    document: globalThis.document,
    DOMRect: globalThis.DOMRect,
};

const placeAt = (element: HTMLElement, box: Box) => {
    element.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: box.top, width: 100, height: box.height });
};

const createTimeline = () => {
    const container = document.createElement('div');
    document.body.append(container);
    placeAt(container, { top: 100, height: 600 });
    const addMessage = (messageId: string, box: Box, parent: HTMLElement = container) => {
        const node = document.createElement('div');
        node.dataset.messageId = messageId;
        placeAt(node, box);
        parent.append(node);
        return node;
    };
    return { container, addMessage };
};

describe('captureMessageViewportAnchor', () => {
    beforeEach(() => {
        const windowInstance = new Window();
        Object.assign(globalThis, {
            window: windowInstance,
            document: windowInstance.document,
            DOMRect: windowInstance.DOMRect,
        });
    });

    afterEach(() => {
        Object.assign(globalThis, originalGlobals);
    });

    test('picks the topmost visible message even when the DOM order differs', () => {
        const { container, addMessage } = createTimeline();
        // A row mounted while scrolling up is appended after the rows below it.
        addMessage('below', { top: 400, height: 200 });
        addMessage('above-edge', { top: 40, height: 200 });
        addMessage('offscreen', { top: -500, height: 300 });

        expect(captureMessageViewportAnchor(container)).toEqual({ messageId: 'above-edge', offsetTop: -60 });
    });

    test('skips a sticky header stuck to the top edge', () => {
        const { container, addMessage } = createTimeline();
        const header = document.createElement('div');
        header.style.position = 'sticky';
        placeAt(header, { top: 100, height: 40 });
        container.append(header);
        addMessage('stuck-user-message', { top: 100, height: 40 }, header);
        addMessage('reply', { top: 120, height: 400 });

        expect(captureMessageViewportAnchor(container)).toEqual({ messageId: 'reply', offsetTop: 20 });
    });

    test('returns null when no message is visible', () => {
        const { container, addMessage } = createTimeline();
        addMessage('gone', { top: -300, height: 200 });

        expect(captureMessageViewportAnchor(container)).toBeNull();
    });
});

describe('the start of an unread reply as an entry target', () => {
    beforeEach(() => {
        const windowInstance = new Window();
        Object.assign(globalThis, {
            window: windowInstance,
            document: windowInstance.document,
            getComputedStyle: windowInstance.getComputedStyle.bind(windowInstance),
        });
    });

    afterEach(() => {
        Object.assign(globalThis, originalGlobals);
        Reflect.deleteProperty(globalThis, 'getComputedStyle');
    });

    const list = (sizes: number[], scrollLength: number) => {
        const tops = sizes.map((_, index) => sizes.slice(0, index).reduce((sum, size) => sum + size, 0));
        return { data: sizes, scrollLength, positionAtIndex: (index: number) => tops[index], sizeAtIndex: (index: number) => sizes[index] };
    };
    const start = { anchor: { messageId: 'a2', rowKey: 'fold:u2' }, index: 2 };

    test('is taken when the stretch from it to the last row is taller than the visible band', () => {
        const target = unreadStartTarget(start, list([100, 300, 40, 900], 700), document.createElement('div'), 100);
        expect(target?.kind).toBe('unread');
        expect(target?.anchor.rowKey).toBe('fold:u2');
    });

    test('is left alone when the end already shows the whole unread stretch', () => {
        expect(unreadStartTarget(start, list([100, 300, 40, 500], 700), document.createElement('div'), 100)).toBeNull();
        expect(unreadStartTarget(null, list([100], 700), document.createElement('div'), 0)).toBeNull();
    });

    test('rows that arrive after the entry still land a reader who touched nothing, once', () => {
        const waiting = { current: { key: 'session', generation: 3 } };
        const now = { key: 'session', generation: 3, running: false };
        const node = document.createElement('div');
        expect(takeLateUnreadTarget(waiting, now, null, list([100], 700), node, 0)).toBeNull();
        expect(waiting.current).not.toBeNull();
        expect(takeLateUnreadTarget(waiting, now, start, list([100, 300, 40, 900], 700), node, 100)?.kind).toBe('unread');
        expect(waiting.current).toBeNull();
    });

    test('a gesture, a running turn or another session ends the wait', () => {
        for (const now of [{ key: 'session', generation: 4, running: false }, { key: 'session', generation: 3, running: true }, { key: 'other', generation: 3, running: false }]) {
            const waiting = { current: { key: 'session', generation: 3 } };
            expect(takeLateUnreadTarget(waiting, now, start, list([100, 300, 40, 900], 700), document.createElement('div'), 100)).toBeNull();
            expect(waiting.current).toBeNull();
        }
    });
});

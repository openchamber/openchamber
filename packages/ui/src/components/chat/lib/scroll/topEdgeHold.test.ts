import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { holdPlaceThroughTopEdge } from './topEdgeHold';

class ResizeObserverStub {
    static instances: ResizeObserverStub[] = [];
    observed: Element[] = [];
    connected = true;
    readonly callback: () => void;
    constructor(callback: () => void) {
        this.callback = callback;
        ResizeObserverStub.instances.push(this);
    }
    observe(target: Element) { this.observed.push(target); }
    disconnect() { this.connected = false; }
    static resize() {
        for (const observer of ResizeObserverStub.instances) if (observer.connected) observer.callback();
    }
}

const STRIP = 36;

describe('holding the reader\'s place when a strip above the transcript appears or leaves', () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'ResizeObserver');
    // The column starts at `columnTop`; the transcript starts below the strips in it.
    let columnTop = 56;
    let strips = 0;
    let scrollTop = 1200;
    let heldAtEnd = false;
    let hidden = false;
    // SAFETY: the hold reads only `top` of a rect.
    const rect = (top: number) => ({ top: hidden ? 0 : top } as DOMRect);
    // SAFETY: the hold calls only `getBoundingClientRect` on the column.
    const root = { getBoundingClientRect: () => rect(columnTop) } as Element;
    // SAFETY: the hold reads only `length` of the node's rect list.
    const rects = () => ({ length: hidden ? 0 : 1 } as DOMRectList);
    // SAFETY: the hold calls only `getBoundingClientRect`, `getClientRects` and `scrollTop` on the scroll node.
    const node = {
        getBoundingClientRect: () => rect(columnTop + strips * STRIP),
        getClientRects: rects,
        get scrollTop() { return scrollTop; },
        set scrollTop(value: number) { scrollTop = value; },
    } as HTMLElement;
    // Where the transcript's content sits on screen: the node's top less what is scrolled away.
    const contentTop = () => columnTop + strips * STRIP - scrollTop;
    const showStrips = (count: number) => {
        strips = count;
        ResizeObserverStub.resize();
    };

    beforeEach(() => {
        ResizeObserverStub.instances = [];
        Object.defineProperty(globalThis, 'ResizeObserver', { value: ResizeObserverStub, configurable: true, writable: true });
        columnTop = 56;
        strips = 0;
        scrollTop = 1200;
        heldAtEnd = false;
        hidden = false;
    });
    afterEach(() => {
        if (previous) Object.defineProperty(globalThis, 'ResizeObserver', previous);
        else Reflect.deleteProperty(globalThis, 'ResizeObserver');
    });

    test('a reader mid-history sees the same text at the same place as strips come and go', () => {
        holdPlaceThroughTopEdge({ node, root, heldAtEnd: () => heldAtEnd });
        const before = contentTop();

        showStrips(1);
        expect(contentTop()).toBe(before);
        showStrips(2);
        expect(contentTop()).toBe(before);
        showStrips(0);
        expect(contentTop()).toBe(before);
        expect(scrollTop).toBe(1200);
    });

    test('a reader the end pin holds is left to it', () => {
        heldAtEnd = true;
        holdPlaceThroughTopEdge({ node, root, heldAtEnd: () => heldAtEnd });
        showStrips(1);
        expect(scrollTop).toBe(1200);

        // A strip that came while pinned is not made up for after the reader lets go.
        heldAtEnd = false;
        ResizeObserverStub.resize();
        expect(scrollTop).toBe(1200);
    });

    test('the whole column moving or resizing from below changes nothing', () => {
        holdPlaceThroughTopEdge({ node, root, heldAtEnd: () => heldAtEnd });
        columnTop = 12;
        ResizeObserverStub.resize();
        expect(scrollTop).toBe(1200);
    });

    test('a transcript hidden and shown again stays where it was, also when a strip came meanwhile', () => {
        strips = 1;
        holdPlaceThroughTopEdge({ node, root, heldAtEnd: () => heldAtEnd });

        hidden = true;
        ResizeObserverStub.resize();
        hidden = false;
        ResizeObserverStub.resize();
        expect(scrollTop).toBe(1200);

        hidden = true;
        ResizeObserverStub.resize();
        hidden = false;
        showStrips(2);
        expect(scrollTop).toBe(1200);

        showStrips(1);
        expect(scrollTop).toBe(1200 - STRIP);
    });

    test('nothing is observed after release, and a browser without ResizeObserver gets no hold', () => {
        const release = holdPlaceThroughTopEdge({ node, root, heldAtEnd: () => heldAtEnd });
        expect(ResizeObserverStub.instances[0]?.observed).toEqual([node]);
        release();
        showStrips(1);
        expect(scrollTop).toBe(1200);

        Reflect.deleteProperty(globalThis, 'ResizeObserver');
        holdPlaceThroughTopEdge({ node, root, heldAtEnd: () => heldAtEnd })();
        expect(scrollTop).toBe(1200);
    });
});

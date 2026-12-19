import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window, type Node as HappyNode, type Range as HappyRange } from 'happy-dom';

import { quoteCapsulePlacer, type QuoteCapsuleAnchor, type QuoteCapsuleBox, type QuoteCapsulePlacement } from './quoteCapsulePlacer';

const { HEIGHT, GAP, widthOf } = quoteCapsulePlacer;

const line = (left: number, top: number, right: number): QuoteCapsuleBox => ({ left, top, right, bottom: top + 20 });

const anchor = (id: string, number: number, at: QuoteCapsuleBox, overrides: Partial<QuoteCapsuleAnchor> = {}): QuoteCapsuleAnchor => ({
    id,
    number,
    line: at,
    rtl: false,
    text: { left: 0, right: 300 },
    column: { left: 0, right: 300 },
    limits: { top: 0, bottom: 10_000 },
    ...overrides,
});

const boxOf = ({ left, top, width }: QuoteCapsulePlacement): QuoteCapsuleBox => ({ left, top, right: left + width, bottom: top + HEIGHT });

const overlaps = (a: QuoteCapsuleBox, b: QuoteCapsuleBox): boolean => (
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
);

const at = (placements: readonly QuoteCapsulePlacement[]) => placements.map(({ id, left, top }) => ({ id, left, top }));

describe('quote capsule placement', () => {
    let dom: Window;
    let root: HTMLElement;
    let boxes: Map<object, QuoteCapsuleBox>;
    let textReads: number;

    const realDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');

    beforeEach(() => {
        dom = new Window();
        Object.defineProperty(globalThis, 'document', { configurable: true, value: dom.document });
        root = document.createElement('div');
        boxes = new Map();
        textReads = 0;
        const rectOf = (node: HappyNode) => {
            const box = boxes.get(node);
            return box ? new dom.DOMRect(box.left, box.top, box.right - box.left, box.bottom - box.top) : new dom.DOMRect();
        };
        Object.defineProperty(dom.Range.prototype, 'getClientRects', {
            value: function (this: HappyRange) {
                textReads += 1;
                return [rectOf(this.startContainer)];
            },
        });
        Object.defineProperty(dom.Element.prototype, 'getBoundingClientRect', {
            value: function (this: HappyNode) { return rectOf(this); },
        });
    });

    afterEach(() => {
        dom.close();
        if (realDocument) Object.defineProperty(globalThis, 'document', realDocument);
        else Reflect.deleteProperty(globalThis, 'document');
    });

    const addLines = (lines: readonly QuoteCapsuleBox[]) => {
        for (const box of lines) {
            const paragraph = document.createElement('p');
            const text = document.createTextNode('text');
            paragraph.append(text);
            root.append(paragraph);
            boxes.set(paragraph, box);
            boxes.set(text, box);
        }
    };

    const place = (anchors: readonly QuoteCapsuleAnchor[], lines: readonly QuoteCapsuleBox[] = []) => {
        addLines(lines);
        return quoteCapsulePlacer.place(root, anchors);
    };

    test('is a circle for one digit and grows with the second', () => {
        expect(widthOf(9)).toBe(HEIGHT);
        expect(widthOf(10)).toBeGreaterThan(HEIGHT);
    });

    test('stands above the start of the first line', () => {
        expect(place([anchor('a', 1, line(20, 40, 120))])).toEqual([
            { id: 'a', number: 1, width: widthOf(1), left: 20, top: 40 - HEIGHT - GAP },
        ]);
    });

    test('stays inside the text at its far edge, with quotes of one start side by side', () => {
        const placements = place([anchor('first', 1, line(290, 40, 300)), anchor('second', 2, line(290.4, 40.2, 300))]);
        expect(at(placements)).toEqual([
            { id: 'first', left: 300 - 2 * widthOf(1) - GAP, top: 18 },
            { id: 'second', left: 300 - widthOf(2), top: 18 },
        ]);
    });

    test('runs from the right in right-to-left text', () => {
        const rtl = { rtl: true, text: { left: 0, right: 150 } };
        const placements = place([anchor('first', 1, line(100, 40, 140), rtl), anchor('second', 2, line(100, 40, 140), rtl)]);
        const left = Object.fromEntries(placements.map((placement) => [placement.id, placement.left]));
        expect(left).toEqual({ first: 140 - widthOf(1), second: 140 - 2 * widthOf(1) - GAP });
    });

    test('goes below a line that has text right above it', () => {
        const lines = [line(0, 40, 300), line(0, 64, 300)];
        expect(at(place([anchor('a', 1, line(20, 64, 120))], lines))).toEqual([{ id: 'a', left: 20, top: 88 }]);
    });

    test('uses the padding beside the column when text stands above and below', () => {
        const lines = [line(0, 40, 300), line(0, 64, 300), line(0, 88, 300)];
        const placements = place([anchor('a', 1, line(20, 64, 120), { column: { left: -64, right: 364 } })], lines);
        expect(at(placements)).toEqual([{ id: 'a', left: -64, top: 65 }]);
    });

    test('does not cover the marker of a list item', () => {
        const list = document.createElement('ul');
        const item = document.createElement('li');
        const text = document.createTextNode('text');
        item.append(text);
        list.append(item);
        addLines([line(0, 40, 300)]);
        root.append(list);
        boxes.set(list, line(0, 64, 300));
        boxes.set(item, line(26, 64, 300));
        boxes.set(text, line(26, 64, 300));
        const placements = quoteCapsulePlacer.place(root, [anchor('a', 1, line(26, 64, 120), { column: { left: -24, right: 324 } })]);
        expect(at(placements)).toEqual([{ id: 'a', left: -24, top: 65 }]);
    });

    test('keeps quotes with different starts apart', () => {
        const lines = [line(0, 40, 300), line(0, 64, 300)];
        const [left, right] = place([anchor('left', 1, line(20, 64, 80)), anchor('right', 2, line(24, 64, 84))], lines);
        expect(overlaps(boxOf(left), boxOf(right))).toBe(false);
        for (const box of lines) {
            expect(overlaps(boxOf(left), box)).toBe(false);
            expect(overlaps(boxOf(right), box)).toBe(false);
        }
    });

    test('never leaves the limits, even with no free place between them', () => {
        const first = line(0, 10, 300);
        expect(at(place([anchor('top', 1, line(20, 10, 80))], [first]))).toEqual([{ id: 'top', left: 20, top: 34 }]);

        const dense = Array.from({ length: 27 }, (_, index) => line(0, 60 + index * 20, 300));
        const limits = { top: 60, bottom: 600 };
        const [placement] = place([anchor('dense', 1, line(20, 100, 80), { limits })], dense);
        const box = boxOf(placement);
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(300);
        expect(box.top).toBeGreaterThanOrEqual(limits.top);
        expect(box.bottom).toBeLessThanOrEqual(limits.bottom);
    });

    test('measures the text around the quote and no other, however long the content is', () => {
        const readsFor = (count: number) => {
            root = document.createElement('div');
            textReads = 0;
            place([anchor('a', 1, line(20, 1000, 120))], Array.from({ length: count }, (_, index) => line(0, index * 40, 300)));
            return textReads;
        };
        const short = readsFor(60);
        expect(short).toBeGreaterThan(0);
        expect(short).toBeLessThan(25);
        expect(readsFor(3000)).toBe(short);
    });
});

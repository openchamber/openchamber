import { expect, test } from 'bun:test';
import { arrowHead, bounds, emptyHistory, enoughExtent, history, penPath, placeText, textPlacement, transformMark, type Mark } from './imageAnnotation';

const box: Mark = { id: 1, kind: 'rectangle', points: [{ x: 50, y: 40 }, { x: 10, y: 20 }], width: 4, color: 'red' };

test('a reverse drag resizes around the opposite corner and undo preserves the old geometry', () => {
    const resized = transformMark(box, box.points[1], { x: 0, y: 0 }, 0);
    expect(bounds(resized.points)).toEqual({ x: 0, y: 0, width: 50, height: 40 });
    const initial = history(emptyHistory, [box]);
    const undo = history(history(initial, [resized]), 'undo');
    expect(undo.marks).toEqual([box]);
    expect(history(undo, 'redo').marks).toEqual([resized]);
    expect(history(history(undo, []), 'redo').marks).toEqual([]);
});

test('a horizontal arrow is valid, a flat ellipse and a short arrow are not', () => {
    const arrow = transformMark({ ...box, kind: 'arrow' }, box.points[0], { x: 18, y: 20 }, 0);
    expect(enoughExtent(arrow)).toBe(true);
    expect(enoughExtent({ ...arrow, kind: 'ellipse' })).toBe(false);
    expect(enoughExtent({ ...arrow, width: 5 })).toBe(false);
    expect(arrowHead(arrow.points, arrow.width)).toContain('10,20');
    expect(penPath([...box.points, { x: 30, y: 0 }])).toContain('Q10 20 20 10');
});

test('text follows the first letter and stays anchored to the moved and resized box', () => {
    const mark: Mark = { ...box, kind: 'text', font: 12, points: [{ x: 10, y: 20 }, { x: 50, y: 40 }] };
    const moved = transformMark(mark, { x: 10, y: 20 }, { x: 20, y: 30 }, -1);
    const resized = transformMark(moved, moved.points[1], { x: 100, y: 70 }, 2);
    const rect = bounds(resized.points);
    expect(textPlacement('مرحبا Hello!', rect)).toEqual({ direction: 'rtl', x: 100 });
    expect(textPlacement('Hello مرحبا!', rect)).toEqual({ direction: 'ltr', x: 20 });
    expect(textPlacement('123 مرحبا!', rect)).toEqual({ direction: 'rtl', x: 100 });
    expect(textPlacement('… שלום!', rect)).toEqual({ direction: 'rtl', x: 100 });
    expect(textPlacement('123!', rect)).toEqual({ direction: 'ltr', x: 20 });
});

test('a label near the edge wraps and moves inside the picture, so the export never cuts it', () => {
    const measure = (line: string) => line.length * 5;
    const picture = { width: 200, height: 100 };
    const mark: Mark = { ...box, kind: 'text', font: 10, points: [{ x: 180, y: 95 }, { x: 180, y: 95 }] };
    const label = placeText(mark, 'this button should be wider', picture, measure);
    expect(label.lines).toEqual(['this button should be', 'wider']);
    const { x, y, width, height } = bounds(label.points);
    expect(x + width).toBeLessThanOrEqual(200);
    expect(y + height).toBeLessThanOrEqual(100);
    expect(placeText(mark, 'x'.repeat(30), picture, measure).lines).toEqual(['x'.repeat(24), 'x'.repeat(6)]);
});

test('a label taller than the picture shrinks until every line is inside', () => {
    const picture = { width: 200, height: 100 };
    const mark: Mark = { ...box, kind: 'text', font: 22, points: [{ x: 10, y: 10 }, { x: 10, y: 10 }] };
    const label = placeText(mark, 'a\nb\nc\nd\ne\nf', picture, (line) => line.length * 11);
    const { y, height } = bounds(label.points);
    expect(label.lines).toHaveLength(6);
    expect(label.font).toBeLessThan(22);
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y + height).toBeLessThanOrEqual(100);
});

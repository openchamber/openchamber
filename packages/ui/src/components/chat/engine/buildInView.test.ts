import { expect, test } from 'bun:test';
import { buildInView } from './buildInView';

const list = (heights: number[], built: Set<number>, scroll: number, builtHeight: number) => ({
    getState: () => ({
        data: [...heights],
        scroll,
        scrollLength: 100,
        contentLength: heights.reduce((sum, height) => sum + height, 0),
        positionAtIndex: (index: number) => heights.slice(0, index).reduce((sum, height) => sum + height, 0),
        sizeAtIndex: (index: number) => heights[index],
        listen: () => () => {},
    }),
    isBuilt: (index: number) => built.has(index),
    ensureBuilt: (index: number) => {
        built.add(index);
        heights[index] = builtHeight;
        return null;
    },
});

test('builds every row the reader would see, following heights that change while it builds', () => {
    const built = new Set([4]);
    expect(buildInView(list([50, 50, 50, 50, 50], built, 50, 30), 0)).toBe(true);
    expect([...built].sort()).toEqual([1, 2, 3, 4]);
});

test('reports nothing to do when the view is already built', () => {
    expect(buildInView(list([50, 50, 50, 50], new Set([1, 2]), 50, 50), 0)).toBe(false);
});

test('an empty chat has nothing to build', () => {
    expect(buildInView(list([], new Set(), 0, 0), 0)).toBe(false);
});

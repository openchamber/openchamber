import { expect, test } from 'bun:test';
import { RowWindow, type WindowSlot } from './transcriptWindow';

type Slot = WindowSlot<string> & { built: boolean; sticky: boolean };

const slots = (count: number, turnSize: number): Slot[] => Array.from({ length: count }, (_, index) => ({
    row: `turn-${Math.floor(index / turnSize)}`, carrier: {} as HTMLElement, index,
    sticky: index % turnSize === 0, built: false, outside: false,
}));

const turnOf = (row: string) => row;
const indices = (list: readonly Slot[]) => list.map((slot) => slot.index).sort((a, b) => a - b);

test('builds the rows inside the near range and the sticky head of their turn', () => {
    const list = slots(20, 5);
    const window = new RowWindow<string, Slot>();
    window.setStickyHeads(list, turnOf);
    const work = window.update(list, { nearStart: 7, nearEnd: 9, keepStart: 6, keepEnd: 11 });
    expect(indices(work.build)).toEqual([5, 7, 8, 9]);
});

test('releases built rows outside the keep range and keeps the sticky head of a kept turn', () => {
    const list = slots(20, 5);
    const window = new RowWindow<string, Slot>();
    window.setStickyHeads(list, turnOf);
    for (const index of [0, 5, 7, 12, 18]) {
        list[index].built = true;
        window.built(list[index]);
    }
    const work = window.update(list, { nearStart: 7, nearEnd: 8, keepStart: 6, keepEnd: 12 });
    expect(indices(work.release)).toEqual([0, 18]);
    expect(indices(work.keep)).toEqual([5, 7, 12]);
});

test('a forgotten row is neither kept nor released', () => {
    const list = slots(10, 10);
    const window = new RowWindow<string, Slot>();
    window.setStickyHeads(list, turnOf);
    list[9].built = true;
    window.built(list[9]);
    window.forget(list[9]);
    const work = window.update(list, { nearStart: 0, nearEnd: 1, keepStart: 0, keepEnd: 2 });
    expect(work.release).toEqual([]);
    expect(work.keep).toEqual([]);
});

import { afterAll, expect, test } from 'bun:test';
import { installDom } from './native/testing/dom';
import { RowWindow, type WindowSlot } from './transcriptWindow';

const dom = installDom();
afterAll(() => dom.restore());

type Slot = WindowSlot<string> & { built: boolean; sticky: boolean };

const slots = (count: number, turnSize: number): Slot[] => Array.from({ length: count }, (_, index) => ({
    row: `turn-${Math.floor(index / turnSize)}`, carrier: document.createElement('div'), index,
    sticky: index % turnSize === 0, built: false, outside: false,
}));

const turnOf = (row: string) => row;
const far = (list: Slot[]) => list.filter((slot) => slot.carrier.hasAttribute('data-row-far')).map((slot) => slot.index);

test('marks rows outside the near range far and builds the rows inside it', () => {
    const list = slots(20, 5);
    const window = new RowWindow<string, Slot>();
    window.setStickyHeads(list, turnOf);
    const work = window.update(list, { nearStart: 7, nearEnd: 9, keepStart: 6, keepEnd: 11 });
    expect(work.build.map((slot) => slot.index).sort((a, b) => a - b)).toEqual([5, 7, 8, 9]);
    expect(far(list)).toEqual(list.map((slot) => slot.index).filter((index) => ![5, 7, 8, 9].includes(index)));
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
    expect(work.release.map((slot) => slot.index).sort((a, b) => a - b)).toEqual([0, 18]);
    expect(work.keep.map((slot) => slot.index).sort((a, b) => a - b)).toEqual([5, 7, 12]);
});

test('moving the near range updates only the rows at its edges', () => {
    const list = slots(40, 40);
    const window = new RowWindow<string, Slot>();
    window.setStickyHeads(list, turnOf);
    window.update(list, { nearStart: 10, nearEnd: 14, keepStart: 5, keepEnd: 20 });
    list[30].carrier.removeAttribute('data-row-far');
    window.update(list, { nearStart: 12, nearEnd: 16, keepStart: 7, keepEnd: 22 });
    expect(far(list).includes(30)).toBe(false);
    expect(list[10].carrier.hasAttribute('data-row-far')).toBe(true);
    expect(list[16].carrier.hasAttribute('data-row-far')).toBe(false);
    window.markStale();
    window.update(list, { nearStart: 12, nearEnd: 16, keepStart: 7, keepEnd: 22 });
    expect(far(list).includes(30)).toBe(true);
});

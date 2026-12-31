import { describe, expect, test } from 'bun:test';
import { planActivityRow, type ActivityRowPlan } from './activityRowPlan';

const STATUS = { phrase: 206, model: 300 };
const entries = (count: number, words = 420, quick = 0) => ({
    named: Array.from({ length: count }, () => (words - 26 - quick) / count),
    icons: Array.from({ length: count }, () => 30),
    quick, end: 26, more: 16,
});
const row = (width: number, pill: ReturnType<typeof entries> | null, phone = true) => planActivityRow({ width, gap: 8, phone, status: STATUS, pill });

const cases: [name: string, width: number, pill: ReturnType<typeof entries>, plan: ActivityRowPlan][] = [
    ['two of four entries at 336px', 336, entries(4), { model: false, named: 0, quick: false, kept: 2, pillWidth: 102 }],
    ['three of four entries at 351px', 351, entries(4), { model: false, named: 0, quick: false, kept: 3, pillWidth: 132 }],
    ['all four entries at 366px, without a count', 366, entries(4), { model: false, named: 0, quick: false, kept: 4, pillWidth: 146 }],
    ['all four entries at 416px', 416, entries(4), { model: false, named: 0, quick: false, kept: 4, pillWidth: 146 }],
    ['three entries without a count at 336px', 336, entries(3), { model: false, named: 0, quick: false, kept: 3, pillWidth: 116 }],
    ['one icon and no model at 351px', 351, entries(1), { model: false, named: 0, quick: false, kept: 1, pillWidth: 56 }],
    ['one icon and the model at 366px', 366, entries(1), { model: true, named: 0, quick: false, kept: 1, pillWidth: 56 }],
    ['the model beside two icons at 416px', 416, entries(2), { model: true, named: 0, quick: false, kept: 2, pillWidth: 86 }],
    ['the words that end exactly at 416px', 416, entries(2, 108), { model: true, named: 2, quick: true, kept: 2, pillWidth: 108 }],
    ['icons for words one pixel too wide at 416px', 416, entries(2, 109), { model: true, named: 0, quick: false, kept: 2, pillWidth: 86 }],
];

describe('while the agent works on a phone', () => {
    for (const [name, width, pill, plan] of cases) {
        test(`the row holds ${name}`, () => {
            expect(row(width, pill)).toEqual(plan);
        });
    }

    test('one entry stays even where the phrase has no room beside it', () => {
        expect(row(200, entries(4))).toEqual({ model: false, named: 0, quick: false, kept: 1, pillWidth: 72 });
        expect(row(200, entries(1))).toEqual({ model: false, named: 0, quick: false, kept: 1, pillWidth: 56 });
    });

    test('without a pill the model needs only its own width', () => {
        expect(row(336, null).model).toBe(true);
        expect(row(300, null).model).toBe(true);
        expect(row(299, null).model).toBe(false);
        expect(row(336, null).pillWidth).toBe(0);
    });
});

describe('while the agent works outside the phone layout', () => {
    const wide: [name: string, width: number, plan: ActivityRowPlan][] = [
        ['the model beside all words at 728px', 728, { model: true, named: 3, quick: true, kept: 3, pillWidth: 420 }],
        ['all words and no model at 727px', 727, { model: false, named: 3, quick: true, kept: 3, pillWidth: 420 }],
        ['all words beside the phrase at 634px', 634, { model: false, named: 3, quick: true, kept: 3, pillWidth: 420 }],
        ['words for the first two entries at 633px', 633, { model: false, named: 2, quick: true, kept: 3, pillWidth: 330 }],
        ['words for the first entry at 543px', 543, { model: false, named: 1, quick: true, kept: 3, pillWidth: 240 }],
        ['words for the first entry without its quick action at 453px', 453, { model: false, named: 1, quick: false, kept: 3, pillWidth: 206 }],
        ['icons at 419px', 419, { model: false, named: 0, quick: false, kept: 3, pillWidth: 116 }],
        ['fewer icons at 329px', 329, { model: false, named: 0, quick: false, kept: 2, pillWidth: 102 }],
    ];
    for (const [name, width, plan] of wide) {
        test(`the row holds ${name}`, () => {
            expect(row(width, entries(3, 420, 34), false)).toEqual(plan);
        });
    }

    test('the model comes back beside a shorter pill that leaves it room', () => {
        expect(row(380, entries(1, 200), false)).toEqual({ model: true, named: 0, quick: false, kept: 1, pillWidth: 56 });
    });
});

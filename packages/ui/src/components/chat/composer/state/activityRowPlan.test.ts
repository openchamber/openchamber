import { describe, expect, test } from 'bun:test';
import { planActivityRow, type ActivityRowPlan } from './activityRowPlan';

const STATUS = { phrase: 206, model: 300 };
const entries = (count: number, words = 420) => ({ words, icons: Array.from({ length: count }, () => 30), end: 26, more: 16 });
const row = (width: number, pill: ReturnType<typeof entries> | null) => planActivityRow({ width, gap: 8, status: STATUS, pill });

const cases: [name: string, width: number, pill: ReturnType<typeof entries>, plan: ActivityRowPlan][] = [
    ['two of four entries at 336px', 336, entries(4), { model: false, words: false, kept: 2, pillWidth: 102 }],
    ['three of four entries at 351px', 351, entries(4), { model: false, words: false, kept: 3, pillWidth: 132 }],
    ['all four entries at 366px, without a count', 366, entries(4), { model: false, words: false, kept: 4, pillWidth: 146 }],
    ['all four entries at 416px', 416, entries(4), { model: false, words: false, kept: 4, pillWidth: 146 }],
    ['three entries without a count at 336px', 336, entries(3), { model: false, words: false, kept: 3, pillWidth: 116 }],
    ['one icon and no model at 351px', 351, entries(1), { model: false, words: false, kept: 1, pillWidth: 56 }],
    ['one icon and the model at 366px', 366, entries(1), { model: true, words: false, kept: 1, pillWidth: 56 }],
    ['the model beside two icons at 416px', 416, entries(2), { model: true, words: false, kept: 2, pillWidth: 86 }],
    ['the words that end exactly at 416px', 416, entries(2, 108), { model: true, words: true, kept: 2, pillWidth: 108 }],
    ['icons for words one pixel too wide at 416px', 416, entries(2, 109), { model: true, words: false, kept: 2, pillWidth: 86 }],
];

describe('while the agent works', () => {
    for (const [name, width, pill, plan] of cases) {
        test(`the row holds ${name}`, () => {
            expect(row(width, pill)).toEqual(plan);
        });
    }

    test('one entry stays even where the phrase has no room beside it', () => {
        expect(row(200, entries(4))).toEqual({ model: false, words: false, kept: 1, pillWidth: 72 });
        expect(row(200, entries(1))).toEqual({ model: false, words: false, kept: 1, pillWidth: 56 });
    });

    test('without a pill the model needs only its own width', () => {
        expect(row(336, null).model).toBe(true);
        expect(row(300, null).model).toBe(true);
        expect(row(299, null).model).toBe(false);
        expect(row(336, null).pillWidth).toBe(0);
    });
});

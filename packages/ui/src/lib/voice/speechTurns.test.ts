import { describe, expect, test } from 'bun:test';
import { resemblesPlayback, speechTurns } from './speechTurns';

function recording() {
    let starts = 0;
    const turns: Int16Array[] = [];
    const accept = speechTurns(() => starts++, turn => turns.push(turn));
    const feed = (count: number, speech: boolean, hold = false) => {
        const samples = new Int16Array(512).fill(speech ? 1 : 0);
        for (let i = 0; i < count; i++) accept(samples, speech ? 0.9 : 0.01, hold);
    };
    return { feed, turns, starts: () => starts };
}

describe('conversation turns', () => {
    test('ignores isolated clicks, keeps word onset, and waits through a short pause', () => {
        const { feed, turns, starts } = recording();
        feed(2, true);
        feed(80, false);
        expect(starts()).toBe(0);
        feed(25, true);
        feed(93, false);
        feed(12, true);
        expect(turns).toHaveLength(0);
        feed(93, false);
        expect(turns).toHaveLength(0);
        feed(1, false);
        expect(starts()).toBe(1);
        expect(turns).toHaveLength(1);
        expect(turns[0].filter(Boolean)).toHaveLength(37 * 512);
        feed(10, true);
        feed(93, false);
        expect(turns).toHaveLength(1);
        feed(1, false);
        expect(turns).toHaveLength(2);
    });

    test('keeps the dictation before the switch in a single turn', () => {
        const { feed, turns } = recording();
        feed(17, true, true);
        feed(100, false, true);
        feed(9, true);
        feed(94, false);
        expect(turns).toHaveLength(1);
        expect(turns[0].filter(Boolean)).toHaveLength(26 * 512);
    });

    test('discards punctuation and speaker bleed but accepts an interruption', () => {
        const reply = 'Відкрий файл і перевір зміни.';
        expect(resemblesPlayback('…', '')).toBe(true);
        expect(resemblesPlayback('І перевір зміни!', reply)).toBe(true);
        expect(resemblesPlayback('Зачекай, перевір інший файл', reply)).toBe(false);
    });
});

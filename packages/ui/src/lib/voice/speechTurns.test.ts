import { describe, expect, test } from 'bun:test';
import { conversationVocabulary, resemblesPlayback, speechTurns } from './speechTurns';

test('short replies receive bounded words from the spoken sentence, without control syntax or negations', () => {
    expect(conversationVocabulary('Не повторюй Framework. Останнє слово — полуни́ця, полуниця!')).toBe('полуниця слово останнє framework повторюй');
    expect(conversationVocabulary('ні так не 12345 abc123 усі')).toBe('');
    expect(conversationVocabulary('alpha bravo charlie delta elephant foxtrot guitar hotel india juliet kitten lemon mango').split(' ')).toHaveLength(12);
});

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
    test('streams more than five minutes as one utterance and drains the last samples once on End', () => {
        let received = 0;
        let finals = 0;
        const accept = speechTurns(() => {}, (pcm, final) => {
            expect(pcm.length).toBeLessThanOrEqual(938 * 512);
            if (pcm.length) {
                expect(pcm[0]).toBe(received / 512);
                received += pcm.length;
                expect(pcm[pcm.length - 1]).toBe(received / 512 - 1);
            }
            if (final) finals++;
        });
        for (let i = 0; i < 10000; i++) accept(new Int16Array(512).fill(i), 1);
        expect(finals).toBe(0);
        accept.finish();
        accept.finish();
        expect(finals).toBe(1);
        expect(received).toBe(10000 * 512);
    });

    test('keeps quiet opening words before the first confident speech detection', () => {
        const turns: Int16Array[] = [];
        const accept = speechTurns(() => {}, samples => turns.push(samples));
        accept(new Int16Array(512).fill(42), 0.31);
        for (let i = 0; i < 24; i++) accept(new Int16Array(512), 0.2);
        for (let i = 0; i < 6; i++) accept(new Int16Array(512).fill(800), 0.9);
        for (let i = 0; i < 94; i++) accept(new Int16Array(512), 0);
        expect(turns[0][0]).toBe(42);
    });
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

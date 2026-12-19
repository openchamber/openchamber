import { expect, test } from 'bun:test';
import { de } from './de';
import { en } from './en';
import { nl } from './nl';
import { sv } from './sv';

test('reads the date in context in each language', () => {
    expect(en.date(2026, 12, 18)).toBe('December eighteenth twenty twenty-six');
    expect(de.date(2026, 12, 18)).toBe('achtzehnten Dezember zweitausendsechsundzwanzig');
    expect(nl.date(2026, 12, 18)).toBe('achttien december tweeduizend zesentwintig');
    expect(sv.date(2026, 12, 18)).toBe('artonde december tjugohundratjugosex');
    expect(en.date(1905, 1, 31)).toBe('January thirty-first nineteen oh five');
    expect(de.date(1999, 3, 3)).toBe('dritten März neunzehnhundertneunundneunzig');
    expect(sv.date(2000, 1, 21)).toBe('tjugoförsta januari tjugohundra');
});

test('keeps scale words and compound endings across groups', () => {
    expect(en.number('100000001084')).toBe('one hundred billion one thousand eighty-four');
    expect(de.number('1001101001')).toBe('eine Milliarde eine Million einhunderteintausendeins');
    expect(nl.number('2000022023')).toBe('twee miljard tweeëntwintigduizend drieëntwintig');
    expect(sv.number('1021001001')).toBe('en miljard tjugoen miljoner ettusenett');
});

test('uses native letter names and leaves unfamiliar words alone', () => {
    expect([en, de, nl, sv].map(p => p.term('CPU'))).toEqual(['cee pee you', 'ze pe u', 'cee pee uu', 'se pe u']);
    for (const p of [en, de, nl, sv]) {
        expect(p.term('M')).toBeDefined();
        expect(p.term('OpenChamber')).toBe('Open Chamber');
        expect(p.term('ONNX')?.toLowerCase()).toBe('onyx');
        expect(p.term('ABCDEFG')).toBeUndefined();
        expect(p.term('constructor')).toBeUndefined();
        expect(p.unit('unknown', '1')).toBeUndefined();
    }
});

test('inflects measurement names without repeating the quantity', () => {
    expect([en, de, nl, sv].map(p => p.unit('ms', '3'))).toEqual(['milliseconds', 'Millisekunden', 'milliseconden', 'millisekunder']);
    expect(en.unit('GB', '1')).toBe('gigabyte');
    expect(en.unit('GB', '1', '5')).toBe('gigabytes');
    expect(de.unit('s', '1')).toBe('Sekunde');
    expect(de.number('1', 's')).toBe('eine');
    expect(de.number('1', 'GB')).toBe('ein');
    expect(sv.number('21', 'min')).toBe('tjugoen');
    expect(nl.unit('min', '2')).toBe('minuten');
    expect(sv.unit('min', '1', '5')).toBe('minuter');
});

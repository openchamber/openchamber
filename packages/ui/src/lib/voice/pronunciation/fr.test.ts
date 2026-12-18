import { expect, test } from 'bun:test';
import { fr } from './fr';
import { it } from './it';
import { es } from './es';
import { pt } from './pt';

test('French agreement changes before mille and feminine units', () => {
    expect(fr.number('71080')).toBe('soixante et onze mille quatre-vingts');
    expect(fr.number('200080003200')).toBe('deux cents milliards quatre-vingts millions trois mille deux cents');
    expect(fr.number('80000')).toBe('quatre-vingt mille');
    expect(fr.number('21', 'ms')).toBe('vingt et une');
    expect(fr.number('21', 'GB')).toBe('vingt et un');
    expect(fr.date(2026, 1, 1)).toBe('premier janvier deux mille vingt-six');
});

test('Italian compounds elide vowels and stress final tré', () => {
    expect(it.number('1001000083')).toBe('un miliardo un milione ottantatré');
    expect(it.number('283181')).toBe('duecentottantatremilacentottantuno');
    expect(it.number('1', 'ms')).toBe('un');
    expect(it.unit('ms', '1', '5')).toBe('millisecondi');
    expect(it.date(2026, 12, 18)).toBe('diciotto dicembre duemilaventisei');
});

test('Spanish counts billions in millions and shortens uno before nouns', () => {
    expect(es.number('21021000000')).toBe('veintiún mil veintiún millones');
    expect(es.number('21', 'ms')).toBe('veintiún');
    expect(es.number('21', '%')).toBe('veintiuno');
    expect(es.date(2026, 12, 18)).toBe('dieciocho de diciembre de dos mil veintiséis');
});

test('Brazilian Portuguese joins hundreds and smaller remainders with e', () => {
    expect(pt.number('2000000100')).toBe('dois bilhões e cem');
    expect(pt.number('1101')).toBe('mil cento e um');
    expect(pt.date(2026, 12, 18)).toBe('dezoito de dezembro de dois mil e vinte e seis');
});

for (const [rules, cpu, m, ms, percent] of [
    [fr, 'cé pé u', 'emme', 'millisecondes', 'pour cent'],
    [it, 'ci pi u', 'emme', 'millisecondi', 'per cento'],
    [es, 'ce pe u', 'eme', 'milisegundos', 'por ciento'],
    [pt, 'cê pê u', 'eme', 'milissegundos', 'por cento'],
] as const) {
    test(`reads CPU as ${cpu} and leaves unrelated words alone`, () => {
        expect(rules.term('CPU')).toBe(cpu);
        expect(rules.term('M')).toBe(m);
        expect(rules.term('Speaker')).toBeDefined();
        expect(rules.term('ABCDEFG')).toBeUndefined();
        expect(rules.term('Speakers')).toBeUndefined();
        expect(rules.unit('ms', '3')).toBe(ms);
        expect(rules.unit('%', '22')).toBe(percent);
        expect(rules.unit('unknown', '1')).toBeUndefined();
    });
}

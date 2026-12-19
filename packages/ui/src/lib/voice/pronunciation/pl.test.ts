import { expect, test } from 'bun:test';
import { cs } from './cs';
import { pl } from './pl';
import { ru } from './ru';

test('Polish uses compound ordinals and keeps procent invariant', () => {
    expect(pl.date(2026, 12, 18)).toBe('osiemnastego grudnia dwa tysiące dwudziestego szóstego roku');
    expect(pl.date(2000, 1, 31)).toBe('trzydziestego pierwszego stycznia dwutysięcznego roku');
    expect(pl.number('123022001084')).toBe('sto dwadzieścia trzy miliardy dwadzieścia dwa miliony tysiąc osiemdziesiąt cztery');
    expect(pl.unit('%', '22')).toBe('procent');
    expect(pl.number('22', 'ms')).toBe('dwadzieścia dwie');
    expect(pl.unit('ms', '22')).toBe('milisekundy');
    expect(pl.unit('ms', '112')).toBe('milisekund');
    expect(pl.unit('GB', '1', '5')).toBe('gigabajta');
    expect(pl.term('CPU')).toBe('ce pe u');
});

test('Czech uses a cardinal year and plural genitive above four', () => {
    expect(cs.date(2026, 12, 18)).toBe('osmnáctého prosince dva tisíce dvacet šest');
    expect(cs.date(1999, 3, 30)).toBe('třicátého března tisíc devět set devadesát devět');
    expect(cs.number('2003021084')).toBe('dvě miliardy tři miliony dvacet jeden tisíc osmdesát čtyři');
    expect(cs.unit('%', '22')).toBe('procent');
    expect(cs.number('1', '%')).toBe('jedno');
    expect(cs.number('2', 'min')).toBe('dvě');
    expect(cs.unit('ms', '3')).toBe('milisekundy');
    expect(cs.unit('MB', '2', '5')).toBe('megabajtu');
    expect(cs.term('CPU')).toBe('cé pé ú');
});

test('Russian inflects the last ordinal and feminine thousands', () => {
    expect(ru.date(2026, 12, 18)).toBe('восемнадцатого декабря две тысячи двадцать шестого года');
    expect(ru.date(1900, 5, 23)).toBe('двадцать третьего мая тысяча девятисотого года');
    expect(ru.date(2000, 2, 29)).toBe('двадцать девятого февраля двухтысячного года');
    expect(ru.number('111021022084')).toBe('сто одиннадцать миллиардов двадцать один миллион двадцать две тысячи восемьдесят четыре');
    expect(ru.unit('%', '22')).toBe('процента');
    expect(ru.number('21', 's')).toBe('двадцать одна');
    expect(ru.unit('min', '111')).toBe('минут');
    expect(ru.unit('s', '21')).toBe('секунда');
    expect(ru.unit('Hz', '5', '0')).toBe('герца');
    expect(ru.term('CPU')).toBe('си пи ю');
});

test('spell short acronyms and leave unknown words and units alone', () => {
    for (const language of [pl, cs, ru]) {
        expect(language.term('M')).toBe(language === ru ? 'эм' : 'em');
        expect(language.term('ABCXYZ')?.split(' ')).toHaveLength(6);
        expect(language.term('ABCDEFG')).toBeUndefined();
        expect(language.term('Unknown')).toBeUndefined();
        expect(language.unit('mph', '3')).toBeUndefined();
    }
});

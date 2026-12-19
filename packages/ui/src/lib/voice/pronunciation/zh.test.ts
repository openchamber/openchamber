import { expect, test } from 'bun:test';
import { zh } from './zh';
import { ja } from './ja';
import { ko } from './ko';

test('reads four-digit groups and internal zeros in each language', () => {
    expect(zh.number('10')).toBe('十');
    expect(zh.number('110')).toBe('一百一十');
    expect(zh.number('1000000010')).toBe('十亿零一十');
    expect(ja.number('10000')).toBe('一万');
    expect(ko.number('10000')).toBe('만');
    expect(ko.number('100000000')).toBe('일억');
    const numbers = (raw: string) => [zh, ja, ko].map(rules => rules.number(raw));
    expect(numbers('0')).toEqual(['零', 'ゼロ', '영']);
    expect(numbers('123400050006')).toEqual(['一千二百三十四亿零五万零六', '千二百三十四億五万六', '천이백삼십사억 오만 육']);
});

test('reads Chinese years digit by digit and Korean irregular months', () => {
    expect(zh.date(2026, 12, 18)).toBe('二零二六年十二月十八日');
    expect(ja.date(2026, 12, 18)).toBe('二千二十六年十二月十八日');
    expect(ko.date(2026, 6, 18)).toBe('이천이십육년 유월 십팔일');
    expect(ko.date(2000, 10, 1)).toBe('이천년 시월 일일');
});

test('reads speaker labels, acronyms and measurements without repeating the value', () => {
    for (const [rules, speaker, m, cpu, ms, percent] of [
        [zh, undefined, 'M', 'CPU', '毫秒', '百分之'],
        [ja, 'スピーカー', 'エム', 'シーピーユー', 'ミリ秒', 'パーセント'],
        [ko, '스피커', '엠', '시피유', '밀리초', '퍼센트'],
    ] as const) {
        expect(rules.term('Speaker')).toBe(speaker);
        expect(rules.term('M')).toBe(m);
        expect(rules.term('CPU')).toBe(cpu);
        expect(rules.term('Unknown')).toBeUndefined();
        expect(rules.term('ABCDEFG')).toBeUndefined();
        expect(rules.unit('ms', '3')).toBe(ms);
        expect(rules.unit('%', '22')).toBe(percent);
        expect(rules.unit('px', '5')).toBeUndefined();
    }
});

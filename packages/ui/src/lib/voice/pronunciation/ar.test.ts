import { expect, test } from 'bun:test';
import { ar } from './ar';
import { he } from './he';
import { hi } from './hi';

test('Arabic dates use ordinals and quantities distinguish dual and plural scales', () => {
    expect(ar.date(2026, 12, 18)).toBe('الثامن عشر من ديسمبر عام ألفين وستة وعشرين');
    expect(ar.date(2000, 1, 1)).toBe('الأول من يناير عام ألفين');
    expect(ar.number('2003004084')).toBe('ملياران وثلاثة ملايين وأربعة آلاف وأربعة وثمانون');
    expect(ar.number('101000')).toBe('مئة ألف وألف');
    expect(ar.number('3', 's')).toBe('ثلاث');
    expect(ar.unit('s', '3')).toBe('ثوانٍ');
    expect(ar.unit('s', '3', '5')).toBe('ثانية');
});

test('Hebrew uses masculine days, feminine years and construct forms before nouns', () => {
    expect(he.date(2026, 12, 18)).toBe('שמונה עשר בדצמבר אלפיים עשרים ושש');
    expect(he.number('2003004084')).toBe('שני מיליארדים שלושה מיליונים ארבעת אלפים שמונים וארבע');
    expect(he.number('2', 'ms')).toBe('שתי');
    expect(he.unit('ms', '2')).toBe('מילישניות');
    expect(he.number('22', '%')).toBe('עשרים ושניים');
    expect(he.unit('%', '22')).toBe('אחוזים');
});

test('Hindi reads irregular tens and groups digits in pairs above thousands', () => {
    expect(hi.date(2026, 12, 18)).toBe('अठारह दिसंबर दो हज़ार छब्बीस');
    expect(hi.number('84')).toBe('चौरासी');
    expect(hi.number('123456789012')).toBe('एक खरब तेईस अरब पैंतालीस करोड़ सड़सठ लाख नवासी हज़ार बारह');
    expect(hi.unit('ms', '3')).toBe('मिलीसेकंड');
});

test('technical labels use local names and spell only short uppercase acronyms', () => {
    for (const [rules, speaker, m, cpu] of [
        [ar, 'سبيكر', 'إم', 'سي بي يو'],
        [he, 'ספיקר', 'אם', 'סי פי יו'],
        [hi, 'स्पीकर', 'एम', 'सी पी यू'],
    ] as const) {
        expect(rules.term('Speaker')).toBe(speaker);
        expect(rules.term('M')).toBe(m);
        expect(rules.term('CPU')).toBe(cpu);
        expect(rules.term('ABCXYZ')?.split(' ')).toHaveLength(6);
        expect(rules.term('UNKNOWN')).toBeUndefined();
        expect(rules.term('Unknown')).toBeUndefined();
        expect(rules.unit('mph', '3')).toBeUndefined();
    }
});

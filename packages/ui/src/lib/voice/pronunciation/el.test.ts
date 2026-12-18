import { expect, test } from 'bun:test';
import { el } from './el';
import { tr } from './tr';
import { th } from './th';

test('Greek distinguishes feminine days and thousands from neuter counts', () => {
    expect(el.number('314004')).toBe('τριακόσιες δεκατέσσερις χιλιάδες τέσσερα');
    expect(el.number('101001001100')).toBe('εκατόν ένα δισεκατομμύρια ένα εκατομμύριο χίλια εκατό');
    expect(el.date(2026, 12, 23)).toBe('είκοσι τρεις Δεκεμβρίου δύο χιλιάδες είκοσι έξι');
    expect(el.date(2000, 5, 1)).toBe('πρώτη Μαΐου δύο χιλιάδες');
    expect(el.unit('ms', '3')).toBe('χιλιοστά του δευτερολέπτου');
    expect(el.unit('s', '1')).toBe('δευτερόλεπτο');
    expect(el.unit('s', '1', '5')).toBe('δευτερόλεπτα');
    expect(el.term('M')).toBe('εμ');
});

test('Turkish omits bir before a lone hundred or thousand', () => {
    expect(tr.number('101001001100')).toBe('yüz bir milyar bir milyon bin yüz');
    expect(tr.date(2026, 12, 18)).toBe('on sekiz Aralık iki bin yirmi altı');
    expect(tr.unit('%', '22')).toBe('yüzde');
    expect(tr.term('M')).toBe('me');
    expect(tr.term('CPU')).toBe('si pi yu');
});

test('Thai counts in groups of a million with special tens and final one', () => {
    expect(th.number('101001000021')).toBe('หนึ่งแสนหนึ่งพันเอ็ดล้านยี่สิบเอ็ด');
    expect(th.number('11')).toBe('สิบเอ็ด');
    expect(th.number('1')).toBe('หนึ่ง');
    expect(th.date(2026, 12, 18)).toBe('สิบแปด ธันวาคม สองพันยี่สิบหก');
    expect(th.unit('ms', '3')).toBe('มิลลิวินาที');
    expect(th.term('CPU')).toBe('ซีพียู');
});

test('technical names and short acronyms expand without changing unknown words', () => {
    for (const rules of [el, tr, th]) {
        for (const label of 'Speaker HolosTTS OpenChamber OpenCode OpenAI ONNX Piper Parakeet GitHub iOS Android macOS RAM JSON ABCXYZ M'.split(' ')) {
            expect(rules.term(label)).toBeTruthy();
        }
        expect(rules.term('ABCDEFG')).toBeUndefined();
        expect(rules.term('Unknown')).toBeUndefined();
        expect(rules.unit('kg', '3')).toBeUndefined();
    }
});

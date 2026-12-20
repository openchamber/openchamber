import type { Pronunciation } from "./types";

const small = 'zero uno due tre quattro cinque sei sette otto nove dieci undici dodici tredici quattordici quindici sedici diciassette diciotto diciannove'.split(' ');
const tens = ['', '', 'venti', 'trenta', 'quaranta', 'cinquanta', 'sessanta', 'settanta', 'ottanta', 'novanta'];
const months = 'gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre'.split(' ');

function compound(n: number): string {
    if (n < 20) return small[n];
    if (n < 100) {
        const prefix = tens[Math.floor(n / 10)];
        const digit = n % 10;
        if (!digit) return prefix;
        return (digit === 1 || digit === 8 ? prefix.slice(0, -1) : prefix) + small[digit];
    }
    const scale = n < 1000 ? 100 : 1000;
    const count = Math.floor(n / scale);
    const rest = n % scale;
    const prefix = scale === 1000
        ? (count === 1 ? 'mille' : compound(count) + 'mila')
        : (count === 1 ? '' : small[count]) + (rest === 8 || (rest >= 80 && rest < 90) ? 'cent' : 'cento');
    return rest ? prefix + compound(rest) : prefix;
}

function cardinal(n: number): string {
    if (n < 1e6) return n === 3 ? 'tre' : compound(n).replace(/tre$/, 'tré');
    const scale = n >= 1e9 ? 1e9 : 1e6;
    const count = Math.floor(n / scale);
    const prefix = count === 1 ? (scale === 1e9 ? 'un miliardo' : 'un milione')
        : `${cardinal(count)} ${scale === 1e9 ? 'miliardi' : 'milioni'}`;
    return n % scale ? `${prefix} ${cardinal(n % scale)}` : prefix;
}

const letters = 'a bi ci di e effe gi acca i i-lunga cappa elle emme enne o pi cu erre esse ti u vi doppia-vu ics ipsilon zeta'.split(' ');
const terms = new Map([
    ['Speaker', 'spìcher'], ['HolosTTS', 'Holos ti ti esse'], ['OpenChamber', 'Open Cèimber'],
    ['OpenCode', 'Open Còud'], ['OpenAI', 'Open ei ai'], ['ONNX', 'ònics'], ['Piper', 'Pàiper'],
    ['Parakeet', 'Parakìt'], ['GitHub', 'Ghit Hab'], ['iOS', 'ai o esse'], ['Android', 'Android'],
    ['macOS', 'Mac o esse'], ['RAM', 'ram'], ['JSON', 'gèison'],
]);
const units = new Map([['ms', 'millisecond'], ['s', 'second'], ['min', 'minut']]);
const fixed = new Map([['%', 'per cento'], ['GB', 'gigabyte'], ['MB', 'megabyte'], ['Hz', 'hertz']]);

export const it: Pronunciation = {
    number: (digits, unit) => digits === '1' && unit && unit !== '%' ? 'un' : cardinal(Number(digits)),
    date: (year, month, day) => `${day === 1 ? 'primo' : cardinal(day)} ${months[month - 1]} ${cardinal(year)}`,
    term: label => terms.get(label) ?? (/^[A-Z]{1,6}$/.test(label) ? [...label].map(c => letters[c.charCodeAt(0) - 65]).join(' ') : undefined),
    unit(suffix, digits, fraction) {
        const stem = units.get(suffix);
        return stem ? stem + (digits === '1' && !fraction ? 'o' : 'i') : fixed.get(suffix);
    },
    decimal: 'virgola', point: 'punto', minus: 'meno',
};

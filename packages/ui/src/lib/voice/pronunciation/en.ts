import type { Pronunciation } from "./types";

const small = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const tens = 'zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const months = 'January February March April May June July August September October November December'.split(' ');
const days = 'first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth twenty-first twenty-second twenty-third twenty-fourth twenty-fifth twenty-sixth twenty-seventh twenty-eighth twenty-ninth thirtieth thirty-first'.split(' ');
const scales = [[1e9, 'billion'], [1e6, 'million'], [1000, 'thousand'], [100, 'hundred']] as const;

function cardinal(n: number): string {
    if (n < 20) return small[n];
    if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? `-${small[n % 10]}` : '');
    for (const [scale, name] of scales) {
        if (n >= scale) {
            return `${cardinal(Math.floor(n / scale))} ${name}` + (n % scale ? ` ${cardinal(n % scale)}` : '');
        }
    }
    throw new RangeError('Invalid number');
}

function yearName(year: number): string {
    const last = year % 100;
    if (year % 1000 < 10) return cardinal(year);
    return `${cardinal(Math.floor(year / 100))} ${last === 0 ? 'hundred' : (last < 10 ? 'oh ' : '') + cardinal(last)}`;
}

const letters = 'ay bee cee dee ee eff gee aitch eye jay kay el em en oh pee cue ar ess tee you vee double-you ex why zee'.split(' ');
const names = new Map(Object.entries({
    Speaker: 'speaker', HolosTTS: 'Holos tee tee ess', OpenChamber: 'Open Chamber', OpenCode: 'Open Code',
    OpenAI: 'Open ay eye', ONNX: 'onyx', Piper: 'Piper', Parakeet: 'parakeet', GitHub: 'Git Hub',
    iOS: 'eye oh ess', Android: 'Android', macOS: 'Mac oh ess', RAM: 'ram', JSON: 'Jason',
}));

export const en: Pronunciation = {
    number: digits => cardinal(Number(digits)),
    date: (year, month, day) => `${months[month - 1]} ${days[day - 1]} ${yearName(year)}`,
    term: label => names.get(label) ?? (/^[A-Z]{1,6}$/.test(label) ? [...label].map(c => letters[c.charCodeAt(0) - 65]).join(' ') : undefined),
    unit(suffix, digits, fraction) {
        const plural = digits === '1' && !fraction ? '' : 's';
        switch (suffix) {
            case '%': return 'percent';
            case 'Hz': return 'hertz';
            case 'ms': return 'millisecond' + plural;
            case 's': return 'second' + plural;
            case 'min': return 'minute' + plural;
            case 'GB': return 'gigabyte' + plural;
            case 'MB': return 'megabyte' + plural;
        }
    },
    decimal: 'point', point: 'dot', minus: 'minus',
};

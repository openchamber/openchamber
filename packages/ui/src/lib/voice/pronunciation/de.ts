import type { Pronunciation } from "./types";

const small = 'null eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf dreizehn vierzehn fünfzehn sechzehn siebzehn achtzehn neunzehn'.split(' ');
const tens = 'null zehn zwanzig dreißig vierzig fünfzig sechzig siebzig achtzig neunzig'.split(' ');
const months = 'Januar Februar März April Mai Juni Juli August September Oktober November Dezember'.split(' ');
const irregular = new Map([[1, 'ersten'], [3, 'dritten'], [7, 'siebten'], [8, 'achten']]);

function cardinal(n: number): string {
    if (n < 20) return small[n];
    if (n < 100) {
        const ones = n % 10;
        return (ones ? (ones === 1 ? 'ein' : small[ones]) + 'und' : '') + tens[Math.floor(n / 10)];
    }
    const scale = n >= 1e9 ? 1e9 : n >= 1e6 ? 1e6 : n >= 1000 ? 1000 : 100;
    const count = Math.floor(n / scale);
    const rest = n % scale ? cardinal(n % scale) : '';
    if (scale < 1e6) {
        return cardinal(count).replace(/eins$/, 'ein') + (scale === 100 ? 'hundert' : 'tausend') + rest;
    }
    const name = scale === 1e6 ? 'Million' : 'Milliarde';
    const group = count === 1 ? `eine ${name}` : `${cardinal(count)} ${name}${scale === 1e6 ? 'en' : 'n'}`;
    return rest ? `${group} ${rest}` : group;
}

const letters = 'a be ze de e ef ge ha i jot ka el em en o pe ku er es te u fau we iks Ypsilon zett'.split(' ');
const names = new Map(Object.entries({
    Speaker: 'Speaker', HolosTTS: 'Holos te te es', OpenChamber: 'Open Chamber', OpenCode: 'Open Code',
    OpenAI: 'Open Ei Ai', ONNX: 'Onyx', Piper: 'Paiper', Parakeet: 'Parakiet', GitHub: 'Git Hab',
    iOS: 'Ai O Es', Android: 'Android', macOS: 'Mäck O Es', RAM: 'Räm', JSON: 'Dschäison',
}));

export const de: Pronunciation = {
    number(digits, unit) {
        if (digits === '1' && unit) return /^(ms|s|min)$/.test(unit) ? 'eine' : 'ein';
        return cardinal(Number(digits));
    },
    date(year, month, day) {
        const ordinal = irregular.get(day) ?? cardinal(day) + (day < 20 ? 'ten' : 'sten');
        const spokenYear = year >= 1100 && year < 2000
            ? cardinal(Math.floor(year / 100)) + 'hundert' + (year % 100 ? cardinal(year % 100) : '')
            : cardinal(year);
        return `${ordinal} ${months[month - 1]} ${spokenYear}`;
    },
    term: label => names.get(label) ?? (/^[A-Z]{1,6}$/.test(label) ? [...label].map(c => letters[c.charCodeAt(0) - 65]).join(' ') : undefined),
    unit(suffix, digits, fraction) {
        const plural = digits === '1' && !fraction ? '' : 'n';
        switch (suffix) {
            case '%': return 'Prozent';
            case 'Hz': return 'Hertz';
            case 'ms': return 'Millisekunde' + plural;
            case 's': return 'Sekunde' + plural;
            case 'min': return 'Minute' + plural;
            case 'GB': return 'Gigabyte';
            case 'MB': return 'Megabyte';
        }
    },
    decimal: 'Komma', point: 'Punkt', minus: 'minus',
};

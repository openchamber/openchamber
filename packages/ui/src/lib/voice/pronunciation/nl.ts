import type { Pronunciation } from "./types";

const small = 'nul een twee drie vier vijf zes zeven acht negen tien elf twaalf dertien veertien vijftien zestien zeventien achttien negentien'.split(' ');
const tens = 'nul tien twintig dertig veertig vijftig zestig zeventig tachtig negentig'.split(' ');
const months = 'januari februari maart april mei juni juli augustus september oktober november december'.split(' ');

function cardinal(n: number): string {
    if (n < 20) return small[n];
    if (n < 100) {
        const ones = n % 10;
        const link = ones === 2 || ones === 3 ? 'ën' : 'en';
        return (ones ? small[ones] + link : '') + tens[Math.floor(n / 10)];
    }
    const scale = n >= 1e9 ? 1e9 : n >= 1e6 ? 1e6 : n >= 1000 ? 1000 : 100;
    const count = Math.floor(n / scale);
    const prefix = count === 1 && scale < 1e6 ? '' : cardinal(count);
    const name = scale === 1e9 ? ' miljard' : scale === 1e6 ? ' miljoen' : scale === 1000 ? 'duizend' : 'honderd';
    return prefix + name + (n % scale ? (scale === 100 ? '' : ' ') + cardinal(n % scale) : '');
}

const letters = 'aa bee cee dee ee ef gee haa ie jee kaa el em en oo pee kuu er es tee uu vee wee iks ij zet'.split(' ');
const names = new Map(Object.entries({
    Speaker: 'speaker', HolosTTS: 'Holos tee tee es', OpenChamber: 'Open Chamber', OpenCode: 'Open Code',
    OpenAI: 'Open ee ai', ONNX: 'onyx', Piper: 'Paiper', Parakeet: 'Parakiet', GitHub: 'Git Hub',
    iOS: 'ai oo es', Android: 'Android', macOS: 'Mac oo es', RAM: 'ram', JSON: 'Jason',
}));

export const nl: Pronunciation = {
    number: digits => cardinal(Number(digits)),
    date(year, month, day) {
        const spokenYear = year >= 1100 && year < 2000
            ? cardinal(Math.floor(year / 100)) + 'honderd' + (year % 100 ? cardinal(year % 100) : '')
            : cardinal(year);
        return `${cardinal(day)} ${months[month - 1]} ${spokenYear}`;
    },
    term: label => names.get(label) ?? (/^[A-Z]{1,6}$/.test(label) ? [...label].map(c => letters[c.charCodeAt(0) - 65]).join(' ') : undefined),
    unit(suffix, digits, fraction) {
        const singular = digits === '1' || Boolean(fraction);
        switch (suffix) {
            case '%': return 'procent';
            case 'Hz': return 'hertz';
            case 'ms': return singular ? 'milliseconde' : 'milliseconden';
            case 's': return singular ? 'seconde' : 'seconden';
            case 'min': return singular ? 'minuut' : 'minuten';
            case 'GB': return 'gigabyte';
            case 'MB': return 'megabyte';
        }
    },
    decimal: 'komma', point: 'punt', minus: 'min',
};

import type { Pronunciation } from "./types";

const small = 'noll ett två tre fyra fem sex sju åtta nio tio elva tolv tretton fjorton femton sexton sjutton arton nitton'.split(' ');
const tens = 'noll tio tjugo trettio fyrtio femtio sextio sjuttio åttio nittio'.split(' ');
const months = 'januari februari mars april maj juni juli augusti september oktober november december'.split(' ');
const days = 'första andra tredje fjärde femte sjätte sjunde åttonde nionde tionde elfte tolfte trettonde fjortonde femtonde sextonde sjuttonde artonde nittonde tjugonde'.split(' ');

function cardinal(n: number, common = false): string {
    if (n === 1 && common) return 'en';
    if (n < 20) return small[n];
    if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? cardinal(n % 10, common) : '');
    const scale = n >= 1e9 ? 1e9 : n >= 1e6 ? 1e6 : n >= 1000 ? 1000 : 100;
    const count = Math.floor(n / scale);
    const rest = n % scale ? cardinal(n % scale, common) : '';
    if (scale < 1e6) {
        const prefix = scale === 100 ? cardinal(count) + 'hundra' : cardinal(count).replace(/ett$/, 'et') + 'tusen';
        return prefix + rest;
    }
    const name = scale === 1e6 ? 'miljon' : 'miljard';
    const group = `${cardinal(count, true)} ${name}${count === 1 ? '' : 'er'}`;
    return rest ? `${group} ${rest}` : group;
}

const letters = 'a be se de e eff ge hå i ji kå ell emm enn o pe ku ärr ess te u ve dubbel-ve ex y säta'.split(' ');
const names = new Map(Object.entries({
    Speaker: 'speaker', HolosTTS: 'Holos te te ess', OpenChamber: 'Open Chamber', OpenCode: 'Open Code',
    OpenAI: 'Open ej aj', ONNX: 'onyx', Piper: 'Pajper', Parakeet: 'Parakit', GitHub: 'Git Habb',
    iOS: 'aj o ess', Android: 'Android', macOS: 'Mack o ess', RAM: 'ram', JSON: 'Jason',
}));

export const sv: Pronunciation = {
    number: (digits, unit) => cardinal(Number(digits), /^(ms|s|min|GB|MB)$/.test(unit ?? '')),
    date(year, month, day) {
        const ordinal = day <= 20 ? days[day - 1] : day === 30 ? 'trettionde' : tens[Math.floor(day / 10)] + days[day % 10 - 1];
        const spokenYear = year >= 1100 && year < 2100
            ? cardinal(Math.floor(year / 100)) + 'hundra' + (year % 100 ? cardinal(year % 100) : '')
            : cardinal(year);
        return `${ordinal} ${months[month - 1]} ${spokenYear}`;
    },
    term: label => names.get(label) ?? (/^[A-Z]{1,6}$/.test(label) ? [...label].map(c => letters[c.charCodeAt(0) - 65]).join(' ') : undefined),
    unit(suffix, digits, fraction) {
        const plural = digits === '1' && !fraction ? '' : 'er';
        switch (suffix) {
            case '%': return 'procent';
            case 'Hz': return 'hertz';
            case 'ms': return 'millisekund' + plural;
            case 's': return 'sekund' + plural;
            case 'min': return 'minut' + plural;
            case 'GB': return 'gigabyte';
            case 'MB': return 'megabyte';
        }
    },
    decimal: 'komma', point: 'punkt', minus: 'minus',
};

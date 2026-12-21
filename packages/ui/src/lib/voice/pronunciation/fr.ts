import type { Pronunciation } from "./types";

const small = 'zéro un deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize dix-sept dix-huit dix-neuf'.split(' ');
const tens = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'];
const months = 'janvier février mars avril mai juin juillet août septembre octobre novembre décembre'.split(' ');

function cardinal(n: number): string {
    if (n < 20) return small[n];
    if (n < 100) {
        if (n === 80) return 'quatre-vingts';
        const base = n >= 80 ? 80 : Math.min(60, n - n % 10);
        const prefix = base === 80 ? 'quatre-vingt' : tens[base / 10];
        const rest = n - base;
        if (!rest) return prefix;
        return prefix + (base !== 80 && (rest === 1 || rest === 11) ? ' et ' : '-') + small[rest];
    }
    const scale = n >= 1e9 ? 1e9 : n >= 1e6 ? 1e6 : n >= 1000 ? 1000 : 100;
    const count = Math.floor(n / scale);
    const rest = n % scale;
    let prefix: string;
    if (scale === 100) prefix = count === 1 ? 'cent' : `${small[count]} cent${rest ? '' : 's'}`;
    else if (scale === 1000) prefix = count === 1 ? 'mille' : `${cardinal(count).replace(/ts$/, 't')} mille`;
    else prefix = `${cardinal(count)} ${scale === 1e6 ? 'million' : 'milliard'}${count === 1 ? '' : 's'}`;
    return rest ? `${prefix} ${cardinal(rest)}` : prefix;
}

const letters = 'a bé cé dé e effe gé ache i ji ka elle emme enne o pé ku erre esse té u vé double-vé ixe i-grec zède'.split(' ');
const terms = new Map([
    ['Speaker', 'spikeur'], ['HolosTTS', 'Holos té té esse'], ['OpenChamber', 'Open Tcheïmbeur'],
    ['OpenCode', 'Open Code'], ['OpenAI', 'Open é aïe'], ['ONNX', 'onyx'], ['Piper', 'Païpeur'],
    ['Parakeet', 'Parakite'], ['GitHub', 'Guit Hub'], ['iOS', 'aïe o esse'], ['Android', 'Androïd'],
    ['macOS', 'Mac o esse'], ['RAM', 'rame'], ['JSON', 'djéson'],
]);
const units = new Map([['ms', 'milliseconde'], ['GB', 'gigaoctet'], ['MB', 'mégaoctet'], ['s', 'seconde'], ['min', 'minute']]);

export const fr: Pronunciation = {
    number(digits, unit) {
        const words = cardinal(Number(digits));
        return unit === 'ms' || unit === 's' || unit === 'min' ? words.replace(/un$/, 'une') : words;
    },
    date: (year, month, day) => `${day === 1 ? 'premier' : cardinal(day)} ${months[month - 1]} ${cardinal(year)}`,
    term: label => terms.get(label) ?? (/^[A-Z]{1,6}$/.test(label) ? [...label].map(c => letters[c.charCodeAt(0) - 65]).join(' ') : undefined),
    unit(suffix, digits) {
        if (suffix === '%') return 'pour cent';
        if (suffix === 'Hz') return 'hertz';
        const noun = units.get(suffix);
        return noun && Number(digits) >= 2 ? noun + 's' : noun;
    },
    decimal: 'virgule', point: 'point', minus: 'moins',
};

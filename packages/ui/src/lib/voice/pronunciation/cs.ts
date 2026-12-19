import type { Pronunciation } from "./types";

const small = 'nula jeden dva tři čtyři pět šest sedm osm devět deset jedenáct dvanáct třináct čtrnáct patnáct šestnáct sedmnáct osmnáct devatenáct'.split(' ');
const tens = '  dvacet třicet čtyřicet padesát šedesát sedmdesát osmdesát devadesát'.split(' ');
const hundreds = ['', 'sto', 'dvě stě', 'tři sta', 'čtyři sta', 'pět set', 'šest set', 'sedm set', 'osm set', 'devět set'];
const scales = ['', 'tisíc tisíce tisíc', 'milion miliony milionů', 'miliarda miliardy miliard'];
const units = new Map([
    ['%', 'procento procenta procent procenta'], ['ms', 'milisekunda milisekundy milisekund milisekundy'],
    ['GB', 'gigabajt gigabajty gigabajtů gigabajtu'], ['MB', 'megabajt megabajty megabajtů megabajtu'],
    ['Hz', 'hertz hertzy hertzů hertzu'], ['s', 'sekunda sekundy sekund sekundy'], ['min', 'minuta minuty minut minuty'],
]);

function noun(n: number, forms: string, fraction?: string) {
    return forms.split(' ')[fraction ? 3 : n === 1 ? 0 : n >= 2 && n <= 4 ? 1 : 2];
}

function cardinal(n: number): string {
    if (!n) return small[0];
    const words: string[] = [];
    for (let i = 0; n; i++, n = Math.floor(n / 1000)) {
        const group = n % 1000;
        if (!group) continue;
        if (i) words.unshift(noun(group, scales[i]));
        if (i && group === 1) continue;
        const rest = group % 100;
        const last = rest < 20 ? rest : rest % 10;
        const end = i === 3 && group === 2 ? 'dvě' : small[last];
        words.unshift(hundreds[Math.floor(group / 100)], tens[Math.floor(rest / 10)], last ? end : '');
    }
    return words.filter(Boolean).join(' ');
}

const months = 'ledna února března dubna května června července srpna září října listopadu prosince'.split(' ');
const days = ' prvního druhého třetího čtvrtého pátého šestého sedmého osmého devátého desátého jedenáctého dvanáctého třináctého čtrnáctého patnáctého šestnáctého sedmnáctého osmnáctého devatenáctého dvacátého'.split(' ');
const letters = 'á bé cé dé é ef gé há í jé ká el em en ó pé kvé er es té ú vé dvojité-vé iks ypsilon zet'.split(' ');
const names = new Map([
    ['Speaker', 'spíkr'], ['HolosTTS', 'Holos té té es'], ['OpenChamber', 'Oupen Čejmbr'],
    ['OpenCode', 'Oupen Koud'], ['OpenAI', 'Oupen ej aj'], ['ONNX', 'Onyx'], ['Piper', 'Pajpr'],
    ['Parakeet', 'Perakít'], ['GitHub', 'Git hab'], ['iOS', 'aj ou es'], ['Android', 'Android'],
    ['macOS', 'mek ou es'], ['RAM', 'ram'], ['JSON', 'džejson'],
]);

export const cs: Pronunciation = {
    number(digits, unit) {
        const feminine = unit === 'ms' || unit === 's' || unit === 'min';
        if (digits === '1' && feminine) return 'jedna';
        if (digits === '1' && unit === '%') return 'jedno';
        if (digits === '2' && (feminine || unit === '%')) return 'dvě';
        return cardinal(Number(digits));
    },
    date(year, month, day) {
        const date = days[day] ?? [day < 30 ? days[20] : 'třicátého', days[day % 10]].filter(Boolean).join(' ');
        return `${date} ${months[month - 1]} ${cardinal(year)}`;
    },
    term: label => names.get(label) ?? (/^[A-Z]{1,6}$/.test(label)
        ? Array.from(label, c => letters[c.charCodeAt(0) - 65]).join(' ') : undefined),
    unit(suffix, digits, fraction) {
        const forms = units.get(suffix);
        return forms && noun(Number(digits), forms, fraction);
    },
    decimal: 'čárka', point: 'tečka', minus: 'minus',
};

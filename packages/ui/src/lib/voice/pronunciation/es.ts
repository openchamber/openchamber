import type { Pronunciation } from "./types";

const small = 'cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis diecisiete dieciocho diecinueve veinte veintiuno veintidós veintitrés veinticuatro veinticinco veintiséis veintisiete veintiocho veintinueve'.split(' ');
const tens = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const hundreds = 'cero ciento doscientos trescientos cuatrocientos quinientos seiscientos setecientos ochocientos novecientos'.split(' ');
const months = 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');

function beforeNoun(words: string): string {
    return words.replace(/veintiuno$/, 'veintiún').replace(/uno$/, 'un');
}

function cardinal(n: number): string {
    if (n < 30) return small[n];
    if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? ` y ${small[n % 10]}` : '');
    if (n === 100) return 'cien';
    const scale = n >= 1e6 ? 1e6 : n >= 1000 ? 1000 : 100;
    const count = Math.floor(n / scale);
    let prefix: string;
    if (scale === 100) prefix = hundreds[count];
    else if (count === 1) prefix = scale === 1000 ? 'mil' : 'un millón';
    else {
        const quantity = beforeNoun(cardinal(count));
        prefix = `${quantity} ${scale === 1000 ? 'mil' : 'millones'}`;
    }
    return n % scale ? `${prefix} ${cardinal(n % scale)}` : prefix;
}

const letters = 'a be ce de e efe ge hache i jota ka ele eme ene o pe cu erre ese te u uve doble-uve equis ye zeta'.split(' ');
const terms = new Map([
    ['Speaker', 'espíker'], ['HolosTTS', 'Holos te te ese'], ['OpenChamber', 'Ópen Chéimber'],
    ['OpenCode', 'Ópen Cóud'], ['OpenAI', 'Ópen ei ai'], ['ONNX', 'ónix'], ['Piper', 'Páiper'],
    ['Parakeet', 'Parakít'], ['GitHub', 'Guit Jab'], ['iOS', 'ai o ese'], ['Android', 'Android'],
    ['macOS', 'Mac o ese'], ['RAM', 'ram'], ['JSON', 'yéison'],
]);
const units = new Map([['ms', 'milisegundo'], ['GB', 'gigabyte'], ['MB', 'megabyte'], ['Hz', 'hercio'], ['s', 'segundo'], ['min', 'minuto']]);

export const es: Pronunciation = {
    number(digits, unit) {
        const words = cardinal(Number(digits));
        return unit && unit !== '%' ? beforeNoun(words) : words;
    },
    date: (year, month, day) => `${cardinal(day)} de ${months[month - 1]} de ${cardinal(year)}`,
    term: label => terms.get(label) ?? (/^[A-Z]{1,6}$/.test(label) ? [...label].map(c => letters[c.charCodeAt(0) - 65]).join(' ') : undefined),
    unit(suffix, digits, fraction) {
        if (suffix === '%') return 'por ciento';
        const noun = units.get(suffix);
        return noun && (digits !== '1' || fraction) ? noun + 's' : noun;
    },
    decimal: 'coma', point: 'punto', minus: 'menos',
};

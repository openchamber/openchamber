import type { Pronunciation } from './types';

const small = [
    'нуль', 'один', 'два', 'три', 'чотири', 'п’ять', 'шість', 'сім', 'вісім', 'дев’ять',
    'десять', 'одинадцять', 'дванадцять', 'тринадцять', 'чотирнадцять', 'п’ятнадцять',
    'шістнадцять', 'сімнадцять', 'вісімнадцять', 'дев’ятнадцять',
];
const tens = ['', '', 'двадцять', 'тридцять', 'сорок', 'п’ятдесят', 'шістдесят', 'сімдесят', 'вісімдесят', 'дев’яносто'];
const hundreds = ['', 'сто', 'двісті', 'триста', 'чотириста', 'п’ятсот', 'шістсот', 'сімсот', 'вісімсот', 'дев’ятсот'];
const scales = ['', 'тисяча тисячі тисяч', 'мільйон мільйони мільйонів', 'мільярд мільярди мільярдів'];
const units = new Map([
    ['%', 'відсоток відсотки відсотків'], ['мс', 'мілісекунда мілісекунди мілісекунд'],
    ['сек', 'секунда секунди секунд'], ['хв', 'хвилина хвилини хвилин'],
    ['ГБ', 'гігабайт гігабайти гігабайтів'], ['МБ', 'мегабайт мегабайти мегабайтів'],
    ['GB', 'гігабайт гігабайти гігабайтів'], ['MB', 'мегабайт мегабайти мегабайтів'],
    ['Гц', 'герц герци герців'], ['млн', scales[2]], ['млрд', scales[3]],
]);

function noun(value: number, forms: string, fractional = false) {
    const [one, few, many] = forms.split(' ');
    if (fractional) return one === 'відсоток' ? 'відсотка' : one.endsWith('а') ? few : one + 'а';
    const last = value % 10;
    const teen = value % 100 >= 11 && value % 100 <= 14;
    return teen || !last || last > 4 ? many : last === 1 ? one : few;
}

function cardinal(value: number, feminine = false): string {
    if (value === 0) return small[0];
    const parts: string[] = [];
    for (let i = 0; value > 0; i++, value = Math.floor(value / 1000)) {
        const group = value % 1000;
        if (!group) continue;
        const rest = group % 100;
        const digit = rest < 20 ? rest : rest % 10;
        const female = i === 1 || (i === 0 && feminine);
        const end = female && digit === 1 ? 'одна' : female && digit === 2 ? 'дві' : small[digit];
        parts.unshift(hundreds[Math.floor(group / 100)], tens[Math.floor(rest / 10)], digit ? end : '', i ? noun(group, scales[i]) : '');
    }
    return parts.filter(Boolean).join(' ');
}

const months = 'січня лютого березня квітня травня червня липня серпня вересня жовтня листопада грудня'.split(' ');
const ordinal = [
    '', 'перш', 'друг', 'трет', 'четверт', 'п’ят', 'шост', 'сьом', 'восьм', 'дев’ят', 'десят',
    'одинадцят', 'дванадцят', 'тринадцят', 'чотирнадцят', 'п’ятнадцят', 'шістнадцят',
    'сімнадцят', 'вісімнадцят', 'дев’ятнадцят', 'двадцят',
];
function dateWords(year: number, month: number, day: number) {
    const ending = day <= 20 ? day : day % 10;
    const date = day === 30 ? 'тридцяте' : [
        day > 20 ? cardinal(day - ending) : '', ordinal[ending] + (ending === 3 ? 'є' : 'е'),
    ].filter(Boolean).join(' ');
    const last = year % 100 < 20 || year % 10 === 0 ? year % 100 : year % 10;
    const decade = ['', '', 'двадцят', 'тридцят', 'сороков', 'п’ятдесят', 'шістдесят', 'сімдесят', 'вісімдесят', 'дев’яност'];
    const stem = ordinal[last] || decade[last / 10];
    const spokenYear = stem
        ? `${cardinal(year - last)} ${stem}${last === 3 ? 'ього' : 'ого'} року`
        : year === 2000 ? 'двотисячного року' : `${cardinal(year)} рік`;
    return `${date} ${months[month - 1]} ${spokenYear}`;
}

const letters = 'ей бі сі ді і еф джі ейч ай джей кей ел ем ен о пі к’ю ар ес ті ю ві дабл-ю екс вай зет'.split(' ');
const names = new Map([
    ['Speaker', 'спікер'], ['HolosTTS', 'Голос-ті-ті-ес'], ['ONNX', 'онікс'],
    ['OpenChamber', 'Опенчеймбер'], ['OpenCode', 'Опенкод'], ['OpenAI', 'Опен-ей-ай'],
    ['Piper', 'Пайпер'], ['Parakeet', 'Паракіт'], ['GitHub', 'Ґітхаб'], ['iOS', 'ай-о-ес'],
    ['Android', 'Андроїд'], ['macOS', 'мак-о-ес'], ['RAM', 'рам'], ['JSON', 'джейсон'],
]);

const aliases = new Map([['ms', 'мс'], ['s', 'сек'], ['min', 'хв'], ['Hz', 'Гц']]);
const formsFor = (key: string) => units.get(aliases.get(key) ?? key);

export const uk: Pronunciation = {
    number: (digits, unit) => cardinal(Number(digits), Boolean(unit && formsFor(unit)?.split(' ')[0].endsWith('а'))),
    date: dateWords,
    term: label => names.get(label) ?? (/^[A-Z]{1,6}$/.test(label)
        ? Array.from(label, c => letters[c.charCodeAt(0) - 65]).join('-') : undefined),
    unit: (suffix, digits, fraction) => {
        const forms = formsFor(suffix);
        return forms && noun(Number(digits.slice(-2)), forms, Boolean(fraction));
    },
    decimal: 'кома', point: 'крапка', minus: 'мінус',
};

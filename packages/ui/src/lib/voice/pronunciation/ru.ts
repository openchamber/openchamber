import type { Pronunciation } from "./types";

const small = 'ноль один два три четыре пять шесть семь восемь девять десять одиннадцать двенадцать тринадцать четырнадцать пятнадцать шестнадцать семнадцать восемнадцать девятнадцать'.split(' ');
const tens = '  двадцать тридцать сорок пятьдесят шестьдесят семьдесят восемьдесят девяносто'.split(' ');
const hundreds = ' сто двести триста четыреста пятьсот шестьсот семьсот восемьсот девятьсот'.split(' ');
const scales = ['', 'тысяча тысячи тысяч', 'миллион миллиона миллионов', 'миллиард миллиарда миллиардов'];
const units = new Map([
    ['%', 'процент процента процентов'], ['ms', 'миллисекунда миллисекунды миллисекунд'],
    ['GB', 'гигабайт гигабайта гигабайт'], ['MB', 'мегабайт мегабайта мегабайт'],
    ['Hz', 'герц герца герц'], ['s', 'секунда секунды секунд'], ['min', 'минута минуты минут'],
]);

function noun(n: number, forms: string, fraction?: string) {
    const last = n % 100 >= 11 && n % 100 <= 14 ? 0 : n % 10;
    return forms.split(' ')[fraction ? 1 : last === 1 ? 0 : last >= 2 && last <= 4 ? 1 : 2];
}

function cardinal(n: number, feminine = false): string {
    if (!n) return small[0];
    const words: string[] = [];
    for (let i = 0; n; i++, n = Math.floor(n / 1000)) {
        const group = n % 1000;
        if (!group) continue;
        const rest = group % 100;
        const last = rest < 20 ? rest : rest % 10;
        const female = i === 1 || (!i && feminine);
        const end = female && last === 1 ? 'одна' : female && last === 2 ? 'две' : small[last];
        words.unshift(hundreds[Math.floor(group / 100)], tens[Math.floor(rest / 10)], last ? end : '',
            i ? noun(group, scales[i]) : '');
    }
    return words.filter(Boolean).join(' ');
}

const months = 'января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split(' ');
const ordinal = ' первого второго третьего четвёртого пятого шестого седьмого восьмого девятого десятого одиннадцатого двенадцатого тринадцатого четырнадцатого пятнадцатого шестнадцатого семнадцатого восемнадцатого девятнадцатого'.split(' ');
const decades = '  двадцатого тридцатого сорокового пятидесятого шестидесятого семидесятого восьмидесятого девяностого'.split(' ');
const prefixes = '  двух трёх четырёх пяти шести семи восьми девяти'.split(' ');

function genitive(n: number): string {
    if (n < 20) return ordinal[n];
    if (n % 1000 === 0) return `${prefixes[n / 1000]}тысячного`;
    const last = n % 100 < 20 || n % 10 === 0 ? n % 100 : n % 10;
    const ending = last ? ordinal[last] || decades[last / 10] : `${prefixes[n % 1000 / 100]}сотого`;
    const base = n - (last || n % 1000);
    return base ? `${cardinal(base).replace(/^одна /, '')} ${ending}` : ending;
}

const letters = 'эй би си ди и эф джи эйч ай джей кей эл эм эн оу пи кью ар эс ти ю ви дабл-ю икс уай зед'.split(' ');
const names = new Map([
    ['Speaker', 'спикер'], ['HolosTTS', 'Голос ти ти эс'], ['OpenChamber', 'Опен Чеймбер'],
    ['OpenCode', 'Опен Код'], ['OpenAI', 'Опен эй ай'], ['ONNX', 'Оникс'], ['Piper', 'Пайпер'],
    ['Parakeet', 'Паракит'], ['GitHub', 'Гитхаб'], ['iOS', 'ай о эс'], ['Android', 'Андроид'],
    ['macOS', 'мак о эс'], ['RAM', 'рэм'], ['JSON', 'джейсон'],
]);

export const ru: Pronunciation = {
    number: (digits, unit) => cardinal(Number(digits), unit === 'ms' || unit === 's' || unit === 'min'),
    date: (year, month, day) => `${genitive(day)} ${months[month - 1]} ${genitive(year)} года`,
    term: label => names.get(label) ?? (/^[A-Z]{1,6}$/.test(label)
        ? Array.from(label, c => letters[c.charCodeAt(0) - 65]).join(' ') : undefined),
    unit(suffix, digits, fraction) {
        const forms = units.get(suffix);
        return forms && noun(Number(digits), forms, fraction);
    },
    decimal: 'запятая', point: 'точка', minus: 'минус',
};

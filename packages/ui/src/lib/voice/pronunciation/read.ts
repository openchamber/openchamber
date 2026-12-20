import type { Pronunciation } from './types';

function numberWords(rules: Pronunciation, raw: string, unit?: string) {
    if (raw.length > 12 || /^0\d/.test(raw)) return Array.from(raw, digit => rules.number(digit)).join(' ');
    return rules.number(raw, unit);
}

function dateWords(rules: Pronunciation, original: string, year: number, month: number, day: number) {
    if (year < 1000 || month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return original;
    return rules.date(year, month, day);
}

function localDigits(text: string, language: string) {
    const commaGrouping = /^(en|ja|zh|ko|hi|he|th|ar)$/.test(language);
    const dotGrouping = /^(de|it|es|pt|nl|tr)$/.test(language);
    return text.replace(/[٠-٩۰-۹०-९๐-๙０-９]/g, digit => {
        const code = digit.charCodeAt(0);
        if (code >= 0x966 && code <= 0x96f) return String(code - 0x966);
        return String(code % 16);
    }).replace(/٪/g, '%').replace(/٫/g, '.').replace(/٬/g, '')
        .replace(/(?<![\d.,])([1-9]\d{0,2})([ ,.\u00a0\u202f])\d{3}(?:\2\d{3})*(?!\d)/g,
            (raw, _, separator: string) => {
                if (separator === ',' && !commaGrouping) return raw;
                if (separator === '.' && !dotGrouping) return raw;
                return raw.split(separator).join('');
            });
}

const token = /(?<![a-zA-Z0-9])(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[./-]\d{1,2}[./-]\d{4}|v?\d+(?:\.\d+){2,}|[a-zA-Z]+\d*|(?:(?<!\p{L})[-−])?(?:\d+[ \t]*[-–—][ \t]*)?\d+(?:[.,]\d+)?(?:[ \t]*(?:%|ms|GB|MB|Hz|min|s|мс|сек|хв|ГБ|МБ|Гц|млн|млрд)(?![a-zA-Zа-яіїєґА-ЯІЇЄҐ]))?)(?![a-zA-Z0-9])/gu;

function measurement(rules: Pronunciation, language: string, raw: string) {
    const parts = /^([-−]?)(?:(\d+)[ \t]*[-–—][ \t]*)?(\d+)(?:([.,])(\d+))?[ \t]*(.*)$/.exec(raw);
    if (!parts) return raw;
    const [, sign, start, digits, , fraction, suffix] = parts;
    const unit = suffix && (rules.unit(suffix, digits, fraction) ?? suffix);
    const range = start ? `${numberWords(rules, start, suffix)}-` : '';
    const integer = numberWords(rules, digits, fraction ? undefined : suffix);
    const decimal = fraction ? ` ${rules.decimal} ${Array.from(fraction, d => rules.number(d)).join(' ')}` : '';
    const value = `${range}${integer}${decimal}`;
    const quantity = suffix === '%' && (language === 'zh' || language === 'tr') ? `${unit} ${value}` : `${value}${unit ? ` ${unit}` : ''}`;
    return sign ? `${rules.minus} ${quantity}` : quantity;
}

export function readTokens(text: string, language: string, rules: Pronunciation) {
    return localDigits(text, language).replace(token, raw => {
        const iso = /^(\d{4})[-/](\d\d?)[-/](\d\d?)$/.exec(raw);
        if (iso) return dateWords(rules, raw, +iso[1], +iso[2], +iso[3]);
        const date = /^(\d\d?)([./-])(\d\d?)\2(\d{4})$/.exec(raw);
        if (date) {
            const monthFirst = language === 'en' && date[2] === '/' && +date[1] <= 12;
            return dateWords(rules, raw, +date[4], +date[monthFirst ? 1 : 3], +date[monthFirst ? 3 : 1]);
        }
        if (/^v?\d+\.\d+\./.test(raw)) {
            return raw.replace(/^v/, '').split('.').map(part => numberWords(rules, part)).join(` ${rules.point} `);
        }
        const name = /^([a-zA-Z]+)(\d*)$/.exec(raw);
        if (!name) return measurement(rules, language, raw);
        const [, label, id] = name;
        if (!id && label.length === 1) return raw;
        const spoken = rules.term(label);
        if (!spoken) return raw;
        return id ? `${spoken}${label.length === 1 ? '-' : ' '}${numberWords(rules, id)}` : spoken;
    });
}

const latin = {
    en: 'the and is to of that you with for this are it not have can will your from which when on at in time took takes use version what ready was has now only test',
    de: 'und der die das ist nicht mit ein eine auch sich auf für wird werden oder aber wenn sind kann dauert benötigt zeit beträgt',
    fr: 'le la les et est une des pour que qui dans pas vous sur avec sont nous cette mais plus prend durée temps utilise',
    es: 'el la los las que es una por para con del como pero más este esta son tiene puede también tarda tiempo versión usa',
    it: 'il la che di è una per non con del della come sono anche questo questa gli nel più essere richiede tempo impiega',
    pt: 'o os as que é uma para com não do da como mas também este esta são você pode leva tempo versão usa',
    pl: 'nie jest się na to że jak ale dla oraz przez czy tym jego można jeśli tego które także czas trwa wynosi',
    nl: 'de het een en van is niet dat met voor ook zijn maar als wordt deze kan naar bij dan duurt tijd gebruikt',
    cs: 'je se na to že jak ale pro nebo jsou může také tento když jeho které být aby ještě trvá čas využití',
    tr: 've bir bu için ile de da ama gibi daha var olarak çok ne her kadar sonra değil olan ise süre sürdü',
    sv: 'och att det är en som för inte med till den kan har ett men också eller från när vara tar tid',
};
const markers = {
    pl: /[łęąńśźż]/i, cs: /[řěůťďň]/i, tr: /[ğışİ]/, pt: /[ãõ]/i,
    es: /[ñ¿¡]/i, de: /[ß]/, fr: /[œçàèê]/i, sv: /[å]/i,
};
const scripts: [string, RegExp][] = [
    ['ja', /[\p{Script=Hiragana}\p{Script=Katakana}]/u], ['ko', /\p{Script=Hangul}/u],
    ['zh', /\p{Script=Han}/u], ['el', /\p{Script=Greek}/u], ['ar', /\p{Script=Arabic}/u],
    ['he', /\p{Script=Hebrew}/u], ['th', /\p{Script=Thai}/u], ['hi', /\p{Script=Devanagari}/u],
];

export function speechLanguage(text: string, fallback?: string): string | undefined {
    const prose = text.replace(/\b(?:[A-Z]{2,}|[A-Za-z]+\d+|OpenChamber|OpenCode|HolosTTS|GitHub|Speaker|ms|Hz|MB|GB)\b/g, ' ');
    const words = new Set(prose.toLowerCase().match(/\p{L}+/gu));
    const hits = (list: string) => list.split(' ').filter(word => words.has(word)).length;
    const english = hits(latin.en);
    if (english < 3 || (prose.match(/[^\p{ASCII}]/gu)?.length ?? 0) > prose.length / 3) {
        for (const [language, pattern] of scripts) if (pattern.test(prose)) return language;
        if (/\p{Script=Cyrillic}/u.test(prose)) {
            if (/[іїєґ]/i.test(prose)) return 'uk';
            if (/[ыэёъ]/i.test(prose)) return 'ru';
            if (hits('це що зараз треба ось було ще вже якщо цього як та становить затримка час')) return 'uk';
            if (hits('это что уже если как и еще сейчас нужно время составляет задержка версия занимает заняло')) return 'ru';
            return fallback === 'ru' ? 'ru' : 'uk';
        }
    }
    let best = fallback;
    let score = 0;
    for (const [language, list] of Object.entries(latin)) {
        const count = hits(list);
        if (count > score) {
            best = language;
            score = count;
        } else if (count && count === score && language === fallback) best = fallback;
    }
    for (const [language, marker] of Object.entries(markers)) {
        if (marker.test(prose) && score <= 1) return language;
    }
    return best;
}

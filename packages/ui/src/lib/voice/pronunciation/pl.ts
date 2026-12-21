import type { Pronunciation } from "./types";

const small = 'zero jeden dwa trzy cztery pięć sześć siedem osiem dziewięć dziesięć jedenaście dwanaście trzynaście czternaście piętnaście szesnaście siedemnaście osiemnaście dziewiętnaście'.split(' ');
const tens = '  dwadzieścia trzydzieści czterdzieści pięćdziesiąt sześćdziesiąt siedemdziesiąt osiemdziesiąt dziewięćdziesiąt'.split(' ');
const hundreds = ' sto dwieście trzysta czterysta pięćset sześćset siedemset osiemset dziewięćset'.split(' ');
const scales = ['', 'tysiąc tysiące tysięcy', 'milion miliony milionów', 'miliard miliardy miliardów'];
const units = new Map([
    ['%', 'procent procent procent procent'], ['ms', 'milisekunda milisekundy milisekund milisekundy'],
    ['GB', 'gigabajt gigabajty gigabajtów gigabajta'], ['MB', 'megabajt megabajty megabajtów megabajta'],
    ['Hz', 'herc herce herców herca'], ['s', 'sekunda sekundy sekund sekundy'], ['min', 'minuta minuty minut minuty'],
]);

function noun(n: number, forms: string, fraction?: string) {
    const few = n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14);
    return forms.split(' ')[fraction ? 3 : n === 1 ? 0 : few ? 1 : 2];
}

function cardinal(n: number, feminine = false): string {
    if (!n) return small[0];
    if (feminine && n === 1) return 'jedna';
    const words: string[] = [];
    for (let i = 0; n; i++, n = Math.floor(n / 1000)) {
        const group = n % 1000;
        if (!group) continue;
        if (i) words.unshift(noun(group, scales[i]));
        if (i && group === 1) continue;
        const rest = group % 100;
        const last = rest < 20 ? rest : rest % 10;
        const end = feminine && !i && last === 2 ? 'dwie' : small[last];
        words.unshift(hundreds[Math.floor(group / 100)], tens[Math.floor(rest / 10)], last ? end : '');
    }
    return words.filter(Boolean).join(' ');
}

const months = 'stycznia lutego marca kwietnia maja czerwca lipca sierpnia września października listopada grudnia'.split(' ');
const ordinal = ' pierwszego drugiego trzeciego czwartego piątego szóstego siódmego ósmego dziewiątego dziesiątego jedenastego dwunastego trzynastego czternastego piętnastego szesnastego siedemnastego osiemnastego dziewiętnastego'.split(' ');
const decades = '  dwudziestego trzydziestego czterdziestego pięćdziesiątego sześćdziesiątego siedemdziesiątego osiemdziesiątego dziewięćdziesiątego'.split(' ');
const prefixes = '  dwu trzy cztero pięcio sześcio siedmio ośmio dziewięcio'.split(' ');
const centuries = ' setnego dwusetnego trzysetnego czterysetnego pięćsetnego sześćsetnego siedemsetnego osiemsetnego dziewięćsetnego'.split(' ');

function genitive(n: number): string {
    if (n < 20) return ordinal[n];
    if (n < 100) return [decades[Math.floor(n / 10)], ordinal[n % 10]].filter(Boolean).join(' ');
    if (n % 100) return `${cardinal(n - n % 100)} ${genitive(n % 100)}`;
    if (n % 1000 === 0) return `${prefixes[n / 1000]}tysięcznego`;
    return `${cardinal(n - n % 1000)} ${centuries[n % 1000 / 100]}`;
}

const letters = 'a be ce de e ef gie ha i jot ka el em en o pe ku er es te u fał wu iks igrek zet'.split(' ');
const names = new Map([
    ['Speaker', 'spiker'], ['HolosTTS', 'Hołos te te es'], ['OpenChamber', 'Ołpen Czejmber'],
    ['OpenCode', 'Ołpen Kołd'], ['OpenAI', 'Ołpen ej aj'], ['ONNX', 'Onyks'], ['Piper', 'Pajper'],
    ['Parakeet', 'Parakit'], ['GitHub', 'Git hab'], ['iOS', 'aj o es'], ['Android', 'Android'],
    ['macOS', 'mak o es'], ['RAM', 'ram'], ['JSON', 'dżejson'],
]);

export const pl: Pronunciation = {
    number: (digits, unit) => cardinal(Number(digits), unit === 'ms' || unit === 's' || unit === 'min'),
    date: (year, month, day) => `${genitive(day)} ${months[month - 1]} ${genitive(year)} roku`,
    term: label => names.get(label) ?? (/^[A-Z]{1,6}$/.test(label)
        ? Array.from(label, c => letters[c.charCodeAt(0) - 65]).join(' ') : undefined),
    unit(suffix, digits, fraction) {
        const forms = units.get(suffix);
        return forms && noun(Number(digits), forms, fraction);
    },
    decimal: 'przecinek', point: 'kropka', minus: 'minus',
};

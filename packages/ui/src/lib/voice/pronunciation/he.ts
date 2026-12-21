import type { Pronunciation } from "./types";

const feminine = 'אפס אחת שתיים שלוש ארבע חמש שש שבע שמונה תשע עשר'.split(' ');
const masculine = 'אפס אחד שניים שלושה ארבעה חמישה שישה שבעה שמונה תשעה עשרה'.split(' ');
const construct = 'אפס אחד שני שלושת ארבעת חמשת ששת שבעת שמונת תשעת עשרת'.split(' ');
const tens = 'אפס עשר עשרים שלושים ארבעים חמישים שישים שבעים שמונים תשעים'.split(' ');

function cardinal(n: number, male = false): string {
    const ones = male ? masculine : feminine;
    if (n <= 10) return ones[n];
    if (n < 20) {
        const first = n === 12 ? (male ? 'שנים' : 'שתים') : ones[n % 10];
        return `${first} ${male ? 'עשר' : 'עשרה'}`;
    }
    if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? ` ו${ones[n % 10]}` : '');
    const scale = n >= 1e9 ? 1e9 : n >= 1e6 ? 1e6 : n >= 1000 ? 1000 : 100;
    const count = Math.floor(n / scale);
    const rest = n % scale;
    let group: string;
    if (scale === 100) {
        group = count === 1 ? 'מאה' : count === 2 ? 'מאתיים' : `${feminine[count]} מאות`;
    } else if (scale === 1000 && count <= 10) {
        group = count === 1 ? 'אלף' : count === 2 ? 'אלפיים' : `${construct[count]} אלפים`;
    } else {
        const noun = scale === 1000 ? 'אלף' : scale === 1e6 ? 'מיליון' : 'מיליארד';
        if (count === 1) group = noun;
        else if (count <= 10) group = `${count === 2 ? 'שני' : masculine[count]} ${scale === 1e6 ? 'מיליונים' : 'מיליארדים'}`;
        else group = `${cardinal(count, true)} ${noun}`;
    }
    if (!rest) return group;
    const conjunction = rest < 20 || (rest < 100 && rest % 10 === 0) ? 'ו' : '';
    return `${group} ${conjunction}${cardinal(rest, male)}`;
}

const months = 'ינואר פברואר מרץ אפריל מאי יוני יולי אוגוסט ספטמבר אוקטובר נובמבר דצמבר'.split(' ');
const letters = 'איי בי סי די אי אף ג׳י אייץ׳ איי ג׳יי קיי אל אם אן או פי קיו אר אס טי יו וי דאבליו אקס וואי זד'.split(' ');
const terms = new Map([
    ['Speaker', 'ספיקר'], ['HolosTTS', 'הולוס טי טי אס'], ['OpenChamber', 'אופן צ׳יימבר'],
    ['OpenCode', 'אופן קוד'], ['OpenAI', 'אופן איי איי'], ['ONNX', 'אוניקס'], ['Piper', 'פייפר'],
    ['Parakeet', 'פאראקיט'], ['GitHub', 'גיטהאב'], ['iOS', 'איי או אס'], ['Android', 'אנדרואיד'],
    ['macOS', 'מאק או אס'], ['RAM', 'ראם'], ['JSON', 'ג׳ייסון'],
]);
const units = new Map([['%', 'אחוז'], ['ms', 'מילישנייה'], ['s', 'שנייה'], ['min', 'דקה'],
    ['GB', 'ג׳יגה בייט'], ['MB', 'מגה בייט'], ['Hz', 'הרץ']]);
const plurals = new Map([['%', 'אחוזים'], ['ms', 'מילישניות'], ['s', 'שניות'], ['min', 'דקות']]);

export const he: Pronunciation = {
    number(digits, unit) {
        const male = unit === '%' || unit === 'GB' || unit === 'MB' || unit === 'Hz';
        if (digits === '2' && unit && units.has(unit)) return male ? 'שני' : 'שתי';
        return cardinal(Number(digits), male);
    },
    date: (year, month, day) => `${cardinal(day, true)} ב${months[month - 1]} ${cardinal(year)}`,
    term: label => terms.get(label) ?? (/^[A-Z]{1,6}$/.test(label) ? [...label].map(c => letters[c.charCodeAt(0) - 65]).join(' ') : undefined),
    unit: (suffix, digits, fraction) => digits === '1' && !fraction ? units.get(suffix) : plurals.get(suffix) ?? units.get(suffix),
    decimal: 'נקודה', point: 'נקודה', minus: 'מינוס',
};

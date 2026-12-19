import type { Pronunciation } from "./types";

const masculine = 'صفر واحد اثنان ثلاثة أربعة خمسة ستة سبعة ثمانية تسعة عشرة'.split(' ');
const feminine = 'صفر واحدة اثنتان ثلاث أربع خمس ست سبع ثماني تسع عشر'.split(' ');
const tens = 'صفر عشرة عشرون ثلاثون أربعون خمسون ستون سبعون ثمانون تسعون'.split(' ');
const hundreds = 'صفر مئة مئتان ثلاثمئة أربعمئة خمسمئة ستمئة سبعمئة ثمانمئة تسعمئة'.split(' ');
const scales = [
    [1e9, 'مليار', 'ملياران', 'مليارات'],
    [1e6, 'مليون', 'مليونان', 'ملايين'],
    [1000, 'ألف', 'ألفان', 'آلاف'],
] as const;

function cardinal(n: number, female = false): string {
    const ones = female ? feminine : masculine;
    if (n <= 10) return ones[n];
    if (n === 11) return female ? 'إحدى عشرة' : 'أحد عشر';
    if (n === 12) return female ? 'اثنتا عشرة' : 'اثنا عشر';
    if (n < 20) return `${ones[n % 10]} ${female ? 'عشرة' : 'عشر'}`;
    if (n < 100) return (n % 10 ? `${ones[n % 10]} و` : '') + tens[Math.floor(n / 10)];
    for (const [scale, singular, dual, plural] of scales) {
        if (n < scale) continue;
        const count = Math.floor(n / scale);
        const tail = count % 100;
        const rest = n % scale;
        let group: string;
        if (tail === 1 || tail === 2) {
            group = (count > 100 ? `${cardinal((count - tail) * scale)} و` : '') + (tail === 1 ? singular : dual);
        } else {
            const prefix = count === 200 ? 'مئتا' : cardinal(count);
            group = `${prefix} ${tail >= 3 && tail <= 10 ? plural : singular}`;
        }
        return rest ? `${group} و${cardinal(rest, female)}` : group;
    }
    return hundreds[Math.floor(n / 100)] + (n % 100 ? ` و${cardinal(n % 100, female)}` : '');
}

const months = 'يناير فبراير مارس أبريل مايو يونيو يوليو أغسطس سبتمبر أكتوبر نوفمبر ديسمبر'.split(' ');
const ordinals = 'الأول الحادي الثاني الثالث الرابع الخامس السادس السابع الثامن التاسع العاشر'.split(' ');
function dayName(day: number): string {
    if (day <= 10) return ordinals[day === 1 ? 0 : day];
    if (day < 20) return `${ordinals[day % 10]} عشر`;
    return (day % 10 ? `${ordinals[day % 10]} و` : '') + (day < 30 ? 'العشرون' : 'الثلاثون');
}

function yearName(year: number): string {
    return cardinal(year).replace(/ألفان/g, 'ألفين').replace(/مئتان/g, 'مئتين')
        .replace(/اثنان/g, 'اثنين').replace(/اثنا عشر/g, 'اثني عشر').replace(/ون$/, 'ين');
}

const letters = 'إيه بي سي دي إي إف جي إتش آي جاي كاي إل إم إن أو بي كيو آر إس تي يو في دابليو إكس واي زد'.split(' ');
const terms = new Map([
    ['Speaker', 'سبيكر'], ['HolosTTS', 'هولوس تي تي إس'], ['OpenChamber', 'أوبن تشيمبر'],
    ['OpenCode', 'أوبن كود'], ['OpenAI', 'أوبن إيه آي'], ['ONNX', 'أونكس'], ['Piper', 'بايبر'],
    ['Parakeet', 'باراكيت'], ['GitHub', 'غيت هاب'], ['iOS', 'آي أو إس'], ['Android', 'أندرويد'],
    ['macOS', 'ماك أو إس'], ['RAM', 'رام'], ['JSON', 'جيسون'],
]);
const units = new Map([
    ['%', 'بالمئة'], ['ms', 'مللي ثانية'], ['GB', 'غيغابايت'], ['MB', 'ميغابايت'],
    ['Hz', 'هرتز'], ['s', 'ثانية'], ['min', 'دقيقة'],
]);

export const ar: Pronunciation = {
    number: (digits, unit) => cardinal(Number(digits), unit === 'ms' || unit === 's' || unit === 'min'),
    date: (year, month, day) => `${dayName(day)} من ${months[month - 1]} عام ${yearName(year)}`,
    term: label => terms.get(label) ?? (/^[A-Z]{1,6}$/.test(label) ? [...label].map(c => letters[c.charCodeAt(0) - 65]).join(' ') : undefined),
    unit(suffix, digits, fraction) {
        const tail = Number(digits) % 100;
        if (!fraction && tail >= 3 && tail <= 10) {
            if (suffix === 's') return 'ثوانٍ';
            if (suffix === 'min') return 'دقائق';
        }
        return units.get(suffix);
    },
    decimal: 'فاصلة', point: 'نقطة', minus: 'سالب',
};

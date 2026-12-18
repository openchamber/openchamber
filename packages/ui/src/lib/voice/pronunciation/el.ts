import type { Pronunciation } from "./types";

const small = 'μηδέν ένα δύο τρία τέσσερα πέντε έξι επτά οκτώ εννέα δέκα έντεκα δώδεκα δεκατρία δεκατέσσερα δεκαπέντε δεκαέξι δεκαεπτά δεκαοκτώ δεκαεννέα'.split(' ');
const feminine = new Map([[1, 'μία'], [3, 'τρεις'], [4, 'τέσσερις'], [13, 'δεκατρείς'], [14, 'δεκατέσσερις']]);
const tens = 'μηδέν δέκα είκοσι τριάντα σαράντα πενήντα εξήντα εβδομήντα ογδόντα ενενήντα'.split(' ');
const hundreds = 'μηδέν εκατόν διακόσια τριακόσια τετρακόσια πεντακόσια εξακόσια επτακόσια οκτακόσια εννιακόσια'.split(' ');
const months = 'Ιανουαρίου Φεβρουαρίου Μαρτίου Απριλίου Μαΐου Ιουνίου Ιουλίου Αυγούστου Σεπτεμβρίου Οκτωβρίου Νοεμβρίου Δεκεμβρίου'.split(' ');

function cardinal(n: number, female = false): string {
    if (n < 20) return female ? feminine.get(n) ?? small[n] : small[n];
    if (n === 100) return 'εκατό';
    const scale = n >= 1e9 ? 1e9 : n >= 1e6 ? 1e6 : n >= 1000 ? 1000 : n >= 100 ? 100 : 10;
    const count = Math.floor(n / scale);
    let prefix: string;
    if (scale === 10) prefix = tens[count];
    else if (scale === 100) prefix = female ? hundreds[count].replace(/α$/, 'ες') : hundreds[count];
    else if (scale === 1000) prefix = count === 1 ? 'χίλια' : `${cardinal(count, true)} χιλιάδες`;
    else {
        const noun = scale === 1e9 ? 'δισεκατομμύρι' : 'εκατομμύρι';
        prefix = `${cardinal(count)} ${noun}${count === 1 ? 'ο' : 'α'}`;
    }
    return n % scale ? `${prefix} ${cardinal(n % scale, female)}` : prefix;
}

const letters = 'έι μπι σι ντι ι εφ τζι έιτς άι τζέι κέι ελ εμ εν όου πι κιου αρ ες τι γιου βι ντάμπλγιου εξ γουάι ζεντ'.split(' ');
const terms = new Map([
    ['Speaker', 'σπίκερ'], ['HolosTTS', 'Χόλος τι τι ες'], ['OpenChamber', 'Όπεν Τσέιμπερ'],
    ['OpenCode', 'Όπεν Κόουντ'], ['OpenAI', 'Όπεν έι άι'], ['ONNX', 'όνιξ'], ['Piper', 'Πάιπερ'],
    ['Parakeet', 'Παρακίτ'], ['GitHub', 'Γκιτ Χαμπ'], ['iOS', 'άι όου ες'], ['Android', 'Άντροιντ'],
    ['macOS', 'Μακ όου ες'], ['RAM', 'ραμ'], ['JSON', 'τζέισον'],
]);
const units = new Map([['%', 'τοις εκατό'], ['GB', 'γιγαμπάιτ'], ['MB', 'μεγαμπάιτ'], ['Hz', 'χερτζ']]);

export const el: Pronunciation = {
    number: digits => cardinal(Number(digits)),
    date: (year, month, day) => `${day === 1 ? 'πρώτη' : cardinal(day, true)} ${months[month - 1]} ${cardinal(year)}`,
    term: label => terms.get(label) ?? (/^[A-Z]{1,6}$/.test(label) ? [...label].map(c => letters[c.charCodeAt(0) - 65]).join(' ') : undefined),
    unit(suffix, digits, fraction) {
        const one = digits === '1' && !fraction;
        if (suffix === 'ms') return one ? 'χιλιοστό του δευτερολέπτου' : 'χιλιοστά του δευτερολέπτου';
        if (suffix === 's') return one ? 'δευτερόλεπτο' : 'δευτερόλεπτα';
        if (suffix === 'min') return one ? 'λεπτό' : 'λεπτά';
        return units.get(suffix);
    },
    decimal: 'κόμμα', point: 'τελεία', minus: 'μείον',
};

import type { Pronunciation } from "./types";

const small = [
    'शून्य एक दो तीन चार पाँच छह सात आठ नौ',
    'दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस',
    'बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस',
    'तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस',
    'चालीस इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास',
    'पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ',
    'साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर',
    'सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्नासी',
    'अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी',
    'नब्बे इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे',
].join(' ').split(' ');
const scales = [[1e11, 'खरब'], [1e9, 'अरब'], [1e7, 'करोड़'], [1e5, 'लाख'], [1000, 'हज़ार'], [100, 'सौ']] as const;

function cardinal(n: number): string {
    const words: string[] = [];
    for (const [scale, name] of scales) {
        if (n < scale) continue;
        words.push(small[Math.floor(n / scale)], name);
        n %= scale;
    }
    if (n || !words.length) words.push(small[n]);
    return words.join(' ');
}

const months = 'जनवरी फ़रवरी मार्च अप्रैल मई जून जुलाई अगस्त सितंबर अक्टूबर नवंबर दिसंबर'.split(' ');
const letters = 'ए बी सी डी ई एफ़ जी एच आई जे के एल एम एन ओ पी क्यू आर एस टी यू वी डब्ल्यू एक्स वाई ज़ेड'.split(' ');
const terms = new Map([
    ['Speaker', 'स्पीकर'], ['HolosTTS', 'होलोस टी टी एस'], ['OpenChamber', 'ओपन चैंबर'],
    ['OpenCode', 'ओपन कोड'], ['OpenAI', 'ओपन ए आई'], ['ONNX', 'ऑनिक्स'], ['Piper', 'पाइपर'],
    ['Parakeet', 'पैराकीट'], ['GitHub', 'गिटहब'], ['iOS', 'आई ओ एस'], ['Android', 'एंड्रॉइड'],
    ['macOS', 'मैक ओ एस'], ['RAM', 'रैम'], ['JSON', 'जेसन'],
]);
const units = new Map([
    ['%', 'प्रतिशत'], ['ms', 'मिलीसेकंड'], ['GB', 'गीगाबाइट'], ['MB', 'मेगाबाइट'],
    ['Hz', 'हर्ट्ज़'], ['s', 'सेकंड'], ['min', 'मिनट'],
]);

export const hi: Pronunciation = {
    number: digits => cardinal(Number(digits)),
    date: (year, month, day) => `${small[day]} ${months[month - 1]} ${cardinal(year)}`,
    term: label => terms.get(label) ?? (/^[A-Z]{1,6}$/.test(label) ? [...label].map(c => letters[c.charCodeAt(0) - 65]).join(' ') : undefined),
    unit: suffix => units.get(suffix),
    decimal: 'दशमलव', point: 'डॉट', minus: 'ऋण',
};

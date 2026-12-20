import type { Pronunciation } from "./types";

const ones = 'ศูนย์ หนึ่ง สอง สาม สี่ ห้า หก เจ็ด แปด เก้า'.split(' ');
const places = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน'];
const months = 'มกราคม กุมภาพันธ์ มีนาคม เมษายน พฤษภาคม มิถุนายน กรกฎาคม สิงหาคม กันยายน ตุลาคม พฤศจิกายน ธันวาคม'.split(' ');

function cardinal(n: number): string {
    if (!n) return ones[0];
    let words = n >= 1e6 ? cardinal(Math.floor(n / 1e6)) + 'ล้าน' : '';
    for (let i = 5; i >= 0; i--) {
        const digit = Math.floor(n / 10 ** i) % 10;
        if (!digit) continue;
        if (i === 1 && digit <= 2) words += digit === 2 ? 'ยี่สิบ' : 'สิบ';
        else if (i === 0 && digit === 1 && words) words += 'เอ็ด';
        else words += ones[digit] + places[i];
    }
    return words;
}

const letters = 'เอ บี ซี ดี อี เอฟ จี เอช ไอ เจ เค แอล เอ็ม เอ็น โอ พี คิว อาร์ เอส ที ยู วี ดับเบิลยู เอ็กซ์ วาย แซด'.split(' ');
const terms = new Map([
    ['Speaker', 'สปีกเกอร์'], ['HolosTTS', 'โฮลอสทีทีเอส'], ['OpenChamber', 'โอเพนเชมเบอร์'],
    ['OpenCode', 'โอเพนโค้ด'], ['OpenAI', 'โอเพนเอไอ'], ['ONNX', 'ออนนิกซ์'], ['Piper', 'ไพเพอร์'],
    ['Parakeet', 'พาราคีต'], ['GitHub', 'กิตฮับ'], ['iOS', 'ไอโอเอส'], ['Android', 'แอนดรอยด์'],
    ['macOS', 'แมคโอเอส'], ['RAM', 'แรม'], ['JSON', 'เจสัน'],
]);
const units = new Map([['%', 'เปอร์เซ็นต์'], ['ms', 'มิลลิวินาที'], ['GB', 'กิกะไบต์'], ['MB', 'เมกะไบต์'], ['Hz', 'เฮิรตซ์'], ['s', 'วินาที'], ['min', 'นาที']]);

export const th: Pronunciation = {
    number: digits => cardinal(Number(digits)),
    date: (year, month, day) => `${cardinal(day)} ${months[month - 1]} ${cardinal(year)}`,
    term: label => terms.get(label) ?? (/^[A-Z]{1,6}$/.test(label) ? [...label].map(c => letters[c.charCodeAt(0) - 65]).join('') : undefined),
    unit: suffix => units.get(suffix),
    decimal: 'จุด', point: 'จุด', minus: 'ลบ',
};

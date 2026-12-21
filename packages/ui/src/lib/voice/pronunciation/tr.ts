import type { Pronunciation } from "./types";

const ones = 'sıfır bir iki üç dört beş altı yedi sekiz dokuz'.split(' ');
const tens = 'sıfır on yirmi otuz kırk elli altmış yetmiş seksen doksan'.split(' ');
const scales = ['', 'bin', 'milyon', 'milyar'];
const months = 'Ocak Şubat Mart Nisan Mayıs Haziran Temmuz Ağustos Eylül Ekim Kasım Aralık'.split(' ');

function cardinal(n: number): string {
    if (!n) return ones[0];
    const words = [];
    for (let i = 3; i >= 0; i--) {
        const group = Math.floor(n / 1000 ** i) % 1000;
        if (!group) continue;
        const hundred = Math.floor(group / 100);
        if (hundred > 1) words.push(ones[hundred]);
        if (hundred) words.push('yüz');
        if (group % 100 >= 10) words.push(tens[Math.floor(group / 10) % 10]);
        if (group % 10 && !(i === 1 && group === 1)) words.push(ones[group % 10]);
        if (i) words.push(scales[i]);
    }
    return words.join(' ');
}

const letters = 'a be ce de e fe ge he i je ke le me ne o pe kü re se te u ve çift-ve iks ye ze'.split(' ');
const terms = new Map([
    ['Speaker', 'spiker'], ['HolosTTS', 'Holos ti ti es'], ['OpenChamber', 'Opın Çeymbır'],
    ['OpenCode', 'Opın Kod'], ['OpenAI', 'Opın ey ay'], ['ONNX', 'oniks'], ['Piper', 'Paypır'],
    ['Parakeet', 'Perakit'], ['GitHub', 'Git Hab'], ['iOS', 'ay o es'], ['Android', 'Android'],
    ['macOS', 'Mek o es'], ['RAM', 'ram'], ['JSON', 'ceysın'], ['CPU', 'si pi yu'],
]);
const units = new Map([['%', 'yüzde'], ['ms', 'milisaniye'], ['GB', 'gigabayt'], ['MB', 'megabayt'], ['Hz', 'hertz'], ['s', 'saniye'], ['min', 'dakika']]);

export const tr: Pronunciation = {
    number: digits => cardinal(Number(digits)),
    date: (year, month, day) => `${cardinal(day)} ${months[month - 1]} ${cardinal(year)}`,
    term: label => terms.get(label) ?? (/^[A-Z]{1,6}$/.test(label) ? [...label].map(c => letters[c.charCodeAt(0) - 65]).join(' ') : undefined),
    unit: suffix => units.get(suffix),
    decimal: 'virgül', point: 'nokta', minus: 'eksi',
};

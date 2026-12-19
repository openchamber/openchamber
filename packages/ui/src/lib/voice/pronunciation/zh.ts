import type { Pronunciation } from "./types";

const digits = '零一二三四五六七八九';
const scales = [[100000000, '亿'], [10000, '万'], [1000, '千'], [100, '百'], [10, '十']] as const;

function cardinal(value: number, initial = true): string {
    for (const [scale, word] of scales) {
        if (value < scale) continue;
        const count = Math.floor(value / scale);
        const rest = value % scale;
        const head = initial && scale === 10 && count === 1 ? '' : cardinal(count, initial);
        const gap = rest && rest < scale / 10 ? '零' : '';
        return head + word + gap + (rest ? cardinal(rest, false) : '');
    }
    return digits[value];
}

const letters = '诶 比 西 迪 伊 艾弗 吉 艾尺 艾 杰 开 艾勒 艾姆 恩 欧 皮 丘 阿尔 艾斯 提 优 维 达不溜 艾克斯 歪 贼德'.split(' ');
const names = new Map([
    ['Speaker', '斯皮克'], ['HolosTTS', '霍洛斯提提艾斯'], ['OpenChamber', '欧朋钱伯'],
    ['OpenCode', '欧朋扣德'], ['OpenAI', '欧朋诶艾'], ['ONNX', '欧尼克斯'],
    ['Piper', '派珀'], ['Parakeet', '帕拉基特'], ['GitHub', '吉特哈布'],
    ['iOS', '艾欧艾斯'], ['Android', '安卓'], ['macOS', '麦克欧艾斯'],
    ['RAM', '内存'], ['JSON', '杰森'],
]);
const units = new Map([
    ['%', '百分之'], ['ms', '毫秒'], ['GB', '吉字节'], ['MB', '兆字节'],
    ['Hz', '赫兹'], ['s', '秒'], ['min', '分钟'],
]);

export const zh: Pronunciation = {
    number: raw => cardinal(Number(raw)),
    date: (year, month, day) => `${Array.from(String(year), d => digits[Number(d)]).join('')}年${cardinal(month)}月${cardinal(day)}日`,
    term: label => names.get(label) ?? (/^[A-Z]{1,6}$/.test(label) ? [...label].map(c => letters[c.charCodeAt(0) - 65]).join('') : undefined),
    unit: suffix => units.get(suffix),
    decimal: '点', point: '点', minus: '负',
};

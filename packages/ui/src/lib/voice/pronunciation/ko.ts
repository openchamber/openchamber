import type { Pronunciation } from "./types";

const scales = [[100000000, '억'], [10000, '만'], [1000, '천'], [100, '백'], [10, '십']] as const;

function cardinal(value: number): string {
    for (const [scale, word] of scales) {
        if (value < scale) continue;
        const count = Math.floor(value / scale);
        const rest = value % scale;
        const head = count === 1 && scale <= 10000 ? '' : cardinal(count);
        const space = rest && scale >= 10000 ? ' ' : '';
        return head + word + space + (rest ? cardinal(rest) : '');
    }
    return '영일이삼사오육칠팔구'[value];
}

const letters = '에이 비 시 디 이 에프 지 에이치 아이 제이 케이 엘 엠 엔 오 피 큐 알 에스 티 유 브이 더블유 엑스 와이 제트'.split(' ');
const names = new Map([
    ['Speaker', '스피커'], ['HolosTTS', '홀로스 티티에스'], ['OpenChamber', '오픈챔버'],
    ['OpenCode', '오픈코드'], ['OpenAI', '오픈에이아이'], ['ONNX', '오닉스'],
    ['Piper', '파이퍼'], ['Parakeet', '패러킷'], ['GitHub', '깃허브'],
    ['iOS', '아이오에스'], ['Android', '안드로이드'], ['macOS', '맥오에스'],
    ['RAM', '램'], ['JSON', '제이슨'],
]);
const units = new Map([
    ['%', '퍼센트'], ['ms', '밀리초'], ['GB', '기가바이트'], ['MB', '메가바이트'],
    ['Hz', '헤르츠'], ['s', '초'], ['min', '분'],
]);

export const ko: Pronunciation = {
    number: raw => cardinal(Number(raw)),
    date(year, month, day) {
        const name = month === 6 ? '유' : month === 10 ? '시' : cardinal(month);
        return `${cardinal(year)}년 ${name}월 ${cardinal(day)}일`;
    },
    term: label => names.get(label) ?? (/^[A-Z]{1,6}$/.test(label) ? [...label].map(c => letters[c.charCodeAt(0) - 65]).join('') : undefined),
    unit: suffix => units.get(suffix),
    decimal: '점', point: '점', minus: '마이너스',
};

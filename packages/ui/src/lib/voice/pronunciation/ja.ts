import type { Pronunciation } from "./types";

const scales = [[100000000, '億'], [10000, '万'], [1000, '千'], [100, '百'], [10, '十']] as const;

function cardinal(value: number): string {
    for (const [scale, word] of scales) {
        if (value < scale) continue;
        const count = Math.floor(value / scale);
        const rest = value % scale;
        const head = count === 1 && scale < 10000 ? '' : cardinal(count);
        return head + word + (rest ? cardinal(rest) : '');
    }
    return value ? '〇一二三四五六七八九'[value] : 'ゼロ';
}

const letters = 'エー ビー シー ディー イー エフ ジー エイチ アイ ジェー ケー エル エム エヌ オー ピー キュー アール エス ティー ユー ブイ ダブリュー エックス ワイ ゼット'.split(' ');
const names = new Map([
    ['Speaker', 'スピーカー'], ['HolosTTS', 'ホロスティーティーエス'], ['OpenChamber', 'オープンチェンバー'],
    ['OpenCode', 'オープンコード'], ['OpenAI', 'オープンエーアイ'], ['ONNX', 'オニキス'],
    ['Piper', 'パイパー'], ['Parakeet', 'パラキート'], ['GitHub', 'ギットハブ'],
    ['iOS', 'アイオーエス'], ['Android', 'アンドロイド'], ['macOS', 'マックオーエス'],
    ['RAM', 'ラム'], ['JSON', 'ジェイソン'],
]);
const units = new Map([
    ['%', 'パーセント'], ['ms', 'ミリ秒'], ['GB', 'ギガバイト'], ['MB', 'メガバイト'],
    ['Hz', 'ヘルツ'], ['s', '秒'], ['min', '分'],
]);

export const ja: Pronunciation = {
    number: raw => cardinal(Number(raw)),
    date: (year, month, day) => `${cardinal(year)}年${cardinal(month)}月${cardinal(day)}日`,
    term: label => names.get(label) ?? (/^[A-Z]{1,6}$/.test(label) ? [...label].map(c => letters[c.charCodeAt(0) - 65]).join('') : undefined),
    unit: suffix => units.get(suffix),
    decimal: '点', point: '点', minus: 'マイナス',
};

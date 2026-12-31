import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { binding } from '../../../native.js';
import { speechAssets } from './speech-assets.js';

type Dictionary = Map<string, { cost: number; reading: string }>;
const transliterate = binding<(text: string, words: Dictionary, kind: 'ja', length: number) => string>('speechLocal.words');

export function japaneseReadings(dir: string) {
  const decoder = new TextDecoder('euc-jp');
  const words: Dictionary = new Map();
  let length = 1;
  for (const name of Object.keys(speechAssets.kokoro).filter(name => name.endsWith('.csv'))) {
    for (const line of decoder.decode(readFileSync(join(dir, name))).split('\n')) {
      const fields = line.split(',');
      const word = fields[0];
      const reading = fields[12];
      if (!word || !reading || !/\p{Script=Han}/u.test(word)) continue;
      const cost = Number(fields[3]);
      if ((words.get(word)?.cost ?? Infinity) <= cost) continue;
      words.set(word, { cost, reading });
      length = Math.max(length, word.length);
    }
  }
  return (text: string) => transliterate(text, words, 'ja', length);
}

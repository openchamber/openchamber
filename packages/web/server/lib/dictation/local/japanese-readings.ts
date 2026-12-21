import { readFileSync } from 'node:fs';
import path from 'node:path';
import { speechAssets } from './speech-assets.js';

export function japaneseReadings(dir: string) {
  const decoder = new TextDecoder('euc-jp');
  const words = new Map<string, { cost: number; reading: string }>();
  let longest = 0;
  for (const file of Object.keys(speechAssets.kokoro)) {
    if (!file.endsWith('.csv')) continue;
    for (const row of decoder.decode(readFileSync(path.join(dir, file))).split('\n')) {
      const [word, , , cost, , , , , , , , , reading] = row.split(',');
      if (!word || !reading || !/\p{Script=Han}/u.test(word)) continue;
      if ((words.get(word)?.cost ?? Infinity) <= Number(cost)) continue;
      words.set(word, { cost: Number(cost), reading });
      longest = Math.max(longest, word.length);
    }
  }
  return (text: string) => {
    let output = '';
    for (let i = 0; i < text.length;) {
      let length = Math.min(longest, text.length - i);
      while (length > 1 && !words.has(text.slice(i, i + length))) length--;
      const word = text.slice(i, i + length);
      output += words.get(word)?.reading ?? word;
      i += length;
    }
    return output;
  };
}

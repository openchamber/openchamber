import { readFileSync } from 'node:fs';
import { binding } from '../../../native.js';
import { phonemizeWithEspeak } from './espeak-phonemizer.js';

export type KokoroLexicon = Map<string, number[]>;
export type KokoroTokens = Set<number>;
const phrases = binding<(text: string, dictionary: KokoroLexicon, kind: 'zh') => number[][]>('speechLocal.words');
const sentences = binding<(input: number[][], tokens: KokoroTokens, merge: boolean) => number[][]>('speechLocal.sentences');

export function loadKokoroTokens(file: string) {
  const tokens: KokoroTokens = new Set();
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const symbol = line.slice(0, line.lastIndexOf(' '));
    if ([...symbol].length === 1) tokens.add(symbol.codePointAt(0) ?? 0);
  }
  return tokens;
}

export function loadKokoroLexicon(files: string[], tokens: KokoroTokens) {
  const lexicon: KokoroLexicon = new Map();
  for (const file of files) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const [word, ...symbols] = line.trim().split(/\s+/);
      if (!word || !symbols.length || lexicon.has(word.toLowerCase())) continue;
      const points = symbols.map(symbol => [...symbol].length === 1 ? symbol.codePointAt(0) ?? -1 : -1);
      if (points.every(point => point >= 0 && tokens.has(point))) lexicon.set(word.toLowerCase(), points);
    }
  }
  return lexicon;
}

export function kokoroPhonemes(text: string, voice: string, tokens: KokoroTokens, lexicon: KokoroLexicon | null) {
  const speak = (run: string) => sentences(phonemizeWithEspeak(run, voice), tokens, false);
  if (!lexicon) return speak(text);
  const normalized = text.replace(/[，:、]/g, ',').replaceAll('；', ';').replaceAll('：', ':')
    .replaceAll('。', '.').replaceAll('？', '?').replaceAll('！', '!').replace(/\s+/g, ' ');
  const chunks = (normalized.match(/[一-鿿]+|[^一-鿿]+/g) ?? []).flatMap(run => {
    if (/^[一-鿿]/.test(run)) return phrases(run, lexicon, 'zh');
    if (!/^[;:,.!?—…"()“”]$/u.test(run)) return speak(run);
    const point = run.codePointAt(0) ?? 32;
    return tokens.has(point) ? [[point]] : [];
  });
  return sentences(chunks, tokens, true);
}

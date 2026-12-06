// external: https://github.com/k2-fsa/sherpa-onnx/blob/v1.13.8/sherpa-onnx/csrc/kokoro-multi-lang-lexicon.cc The 1.13.8 Kokoro front end that sherpa-onnx 2.x removed.
import { readFileSync } from 'fs';

import { phonemizeWithEspeak } from './espeak-phonemizer.js';

export type KokoroLexicon = Map<string, number[]>;
export type KokoroTokens = Set<number>;

const PUNCTUATION = new Set([';', ':', ',', '.', '!', '?', '—', '…', '"', '(', ')', '“', '”']);
const PUNCTUATION_REPLACEMENTS: Array<[RegExp, string]> = [
  [/，/g, ','], [/:/g, ','], [/、/g, ','], [/；/g, ';'], [/：/g, ':'], [/。/g, '.'], [/？/g, '?'], [/！/g, '!'], [/\s+/g, ' '],
];
const SCRIPT_RUNS = /[一-鿿]+|[^一-鿿]+/g;
const CHINESE_RUN = /^[一-鿿]+$/;
const MAX_PHRASE_CHARS = 10;
const MAX_SENTENCE_PHONEMES = 400;
const FULL_STOP = 0x2e;
const SPACE = 0x20;

export function loadKokoroTokens(file: string): KokoroTokens {
  const tokens: KokoroTokens = new Set();
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const symbol = [...line.slice(0, line.lastIndexOf(' '))];
    if (symbol.length === 1) tokens.add(symbol[0]?.codePointAt(0) ?? 0);
  }
  return tokens;
}

export function loadKokoroLexicon(files: string[], tokens: KokoroTokens): KokoroLexicon {
  const lexicon: KokoroLexicon = new Map();
  for (const file of files) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const [word, ...phones] = line.trim().split(/\s+/);
      if (!word || phones.length === 0) continue;
      const key = word.toLowerCase();
      if (lexicon.has(key)) continue;
      const codePoints = phones.map((phone) => (phone.length > 0 && [...phone].length === 1 ? phone.codePointAt(0) : undefined));
      if (codePoints.some((cp) => cp === undefined || !tokens.has(cp))) continue;
      lexicon.set(key, codePoints.map((cp) => cp ?? 0));
    }
  }
  return lexicon;
}

function espeakSentences(text: string, voice: string, tokens: KokoroTokens) {
  return phonemizeWithEspeak(text, voice)
    .map((sentence) => sentence.filter((cp) => tokens.has(cp)).flatMap((cp) => (cp === FULL_STOP ? [cp, SPACE] : [cp])))
    .filter((sentence) => sentence.length > 0);
}

function wordPhonemes(word: string, lexicon: KokoroLexicon): number[] {
  const known = lexicon.get(word);
  if (known) return known;
  const chars = [...word];
  if (chars.length === 1) return [];
  return chars.flatMap((char) => wordPhonemes(char, lexicon));
}

function chineseSentences(run: string, lexicon: KokoroLexicon): number[][] {
  const chars = [...run];
  const sentences: number[][] = [];
  let current: number[] = [];
  for (let start = 0; start < chars.length;) {
    let end = Math.min(start + MAX_PHRASE_CHARS, chars.length);
    while (end > start + 1 && !lexicon.has(chars.slice(start, end).join(''))) end -= 1;
    const phonemes = wordPhonemes(chars.slice(start, end).join(''), lexicon);
    if (current.length > 0 && current.length + phonemes.length > MAX_SENTENCE_PHONEMES) {
      sentences.push(current);
      current = [];
    }
    current.push(...phonemes);
    start = end;
  }
  return current.length > 0 ? [...sentences, current] : sentences;
}

function runSentences(run: string, voice: string, tokens: KokoroTokens, lexicon: KokoroLexicon): number[][] {
  if (CHINESE_RUN.test(run)) {
    return chineseSentences(run, lexicon);
  }
  if (PUNCTUATION.has(run)) {
    const cp = run.codePointAt(0) ?? SPACE;
    return tokens.has(cp) ? [[cp]] : [];
  }
  return espeakSentences(run, voice, tokens);
}

export function kokoroPhonemes(text: string, voice: string, tokens: KokoroTokens, lexicon: KokoroLexicon | null): number[][] {
  if (!lexicon) {
    return espeakSentences(text, voice, tokens);
  }
  const normalized = PUNCTUATION_REPLACEMENTS.reduce((acc, [pattern, replacement]) => acc.replace(pattern, replacement), text);
  const sentences: number[][] = [];
  for (const run of normalized.match(SCRIPT_RUNS) ?? []) {
    for (const sentence of runSentences(run, voice, tokens, lexicon)) {
      const previous = sentences.at(-1);
      const length = sentence.length + 2;
      if (previous && length <= 12 && (previous.length + 2 + length < 50 || length < 5) && previous.length + sentence.length <= MAX_SENTENCE_PHONEMES) {
        previous.push(...sentence);
      } else {
        sentences.push(sentence);
      }
    }
  }
  return sentences;
}

import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import os from 'os';
import path from 'path';
import { afterAll, describe, expect, it } from 'vitest';

import { kokoroPhonemes, loadKokoroLexicon, loadKokoroTokens } from './kokoro-frontend.js';

const text = (sentences) => sentences.map((sentence) => String.fromCodePoint(...sentence));

describe('kokoroPhonemes', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'kokoro-lexicon-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const tokensFile = path.join(dir, 'tokens.txt');
  const symbols = [...';:,.!? ', ...'nihaosjxyz', ...'həlo', 'ʊ', 'ˈ', 'ɛ'];
  writeFileSync(tokensFile, symbols.map((symbol, id) => `${symbol} ${id}`).join('\n'));
  const tokens = loadKokoroTokens(tokensFile);
  const lexiconFile = path.join(dir, 'lexicon-zh.txt');
  writeFileSync(lexiconFile, ['你好 n i h a o', '你 x', '好 y', '世 s', '界 j', '不 b', '呣 ❓', 'z z', ''].join('\n'));
  const lexicon = loadKokoroLexicon([lexiconFile], tokens);

  it('reads Chinese from the lexicon, longest phrase first, and joins short runs into one sentence', () => {
    expect(text(kokoroPhonemes('你好，世界。', 'en-us', tokens, lexicon))).toEqual(['nihao,sj.']);
  });

  it('drops a word whose phonemes the model has no token for', () => {
    expect(text(kokoroPhonemes('不呣世', 'en-us', tokens, lexicon))).toEqual(['s']);
  });

  it('breaks a long Chinese run between phrases before sherpa-onnx would cut it', () => {
    const sentences = text(kokoroPhonemes('你好'.repeat(90), 'en-us', tokens, lexicon));
    expect(sentences.map((sentence) => sentence.length)).toEqual([400, 50]);
    expect(sentences.every((sentence) => /^(nihao)+$/.test(sentence))).toBe(true);
  });

  it('keeps a short run out of a sentence it would push past 400 phonemes', () => {
    const sentences = text(kokoroPhonemes(`${'你好'.repeat(80)}你。`, 'en-us', tokens, lexicon));
    expect(sentences.map((sentence) => sentence.length)).toEqual([400, 2]);
  });

  it('reads other runs with espeak-ng, keeps only known phonemes and adds a space after each full stop', () => {
    const [sentence] = text(kokoroPhonemes('Hello.', 'en-us', tokens, null));
    expect(sentence).toMatch(/^h.*l.*\. $/u);
    expect([...sentence].every((char) => symbols.includes(char))).toBe(true);
  });
});

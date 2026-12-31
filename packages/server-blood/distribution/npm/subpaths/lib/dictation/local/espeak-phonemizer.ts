import { platformRequire } from '../../../platform-require.js';
import { dirname, sep } from 'node:path';

const load = platformRequire();
interface Phonemizer {
  initialize(directory: string): number;
  phonemize(text: string, voice: string): number[][] | null;
}
let engine: Phonemizer | undefined;

export function phonemizeWithEspeak(text: string, voice: string) {
  if (!engine) {
    const addon: Phonemizer = load('piper-phonemize-node');
    const dir = dirname(load.resolve('piper-phonemize-node/package.json')).replace(`app.asar${sep}`, `app.asar.unpacked${sep}`);
    if (addon.initialize(dir) < 0) throw new Error(`Failed to initialize espeak-ng from ${dir}`);
    engine = addon;
  }
  const result = engine.phonemize(text, voice);
  if (!result) throw new Error(`espeak-ng failed to phonemize text with voice ${voice}`);
  return result.filter(sentence => sentence.length);
}

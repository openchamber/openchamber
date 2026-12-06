import { createRequire } from 'module';
import path from 'path';

const require = createRequire(import.meta.url);

interface PiperPhonemize {
  initialize(dataDir: string): number;
  phonemize(text: string, voice: string): number[][] | null;
}

let phonemizer: PiperPhonemize | null = null;

function loadPhonemizer(): PiperPhonemize {
  if (phonemizer) {
    return phonemizer;
  }
  const loaded: PiperPhonemize = require('piper-phonemize-node');
  const dataDir = path
    .dirname(require.resolve('piper-phonemize-node/package.json'))
    .replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
  if (loaded.initialize(dataDir) < 0) {
    throw new Error(`Failed to initialize espeak-ng from ${dataDir}`);
  }
  phonemizer = loaded;
  return loaded;
}

export function phonemizeWithEspeak(text: string, voice: string): number[][] {
  const sentences = loadPhonemizer().phonemize(text, voice);
  if (!sentences) {
    throw new Error(`espeak-ng failed to phonemize text with voice ${voice}`);
  }
  return sentences.filter((sentence) => sentence.length > 0);
}

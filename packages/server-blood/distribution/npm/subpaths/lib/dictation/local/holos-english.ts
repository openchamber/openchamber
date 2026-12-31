import { binding } from '../../../native.js';
import { phonemizeWithEspeak } from './espeak-phonemizer.js';

export const ukrainianSounds = binding<(phones: string) => string>('speechLocal.sounds');

export function pronounceEnglish(text: string) {
  return text.replace(/[a-z]+(?:['’][a-z]+)*/gi, word => ukrainianSounds(
    phonemizeWithEspeak(word, 'en-us').map(sentence => String.fromCodePoint(...sentence)).join(' '),
  ));
}

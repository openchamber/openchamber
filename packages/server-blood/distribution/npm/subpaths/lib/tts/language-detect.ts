import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/tts/language-detect.js';
export type { DetectedTextLanguage } from '../../../contracts/lib/tts/language-detect.js';

const detect = binding<(text: string, words: string) => API.DetectedTextLanguage>('speech.language');
export function detectTextLanguage(text: string): API.DetectedTextLanguage {
  return detect(text, text.toLowerCase().split(/[^\p{L}\p{M}']+/u).filter(Boolean).join(' '));
}
export const pickVoiceForLanguage = binding<typeof API.pickVoiceForLanguage>('speech.voice');
export const languageOfLocale = binding<typeof API.languageOfLocale>('speech.locale');

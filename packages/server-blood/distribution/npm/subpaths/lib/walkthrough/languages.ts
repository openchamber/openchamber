import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/walkthrough/languages.js';
export type { Language, ResolvedLanguage } from '../../../contracts/lib/walkthrough/languages.js';

export const DEFAULT_LANGUAGE = 'en';
const LANGUAGE_NAMES: typeof API.__testing.LANGUAGE_NAMES = {
  en: 'English', de: 'German', fr: 'French', nl: 'Dutch', 'zh-CN': 'Simplified Chinese', 'zh-TW': 'Traditional Chinese',
  uk: 'Ukrainian', es: 'Spanish', 'pt-BR': 'Brazilian Portuguese', ko: 'Korean', pl: 'Polish', ja: 'Japanese',
  tr: 'Turkish', ar: 'Arabic', he: 'Hebrew', it: 'Italian', gl: 'Galician',
};
const resolve = binding<(value: Parameters<typeof API.resolveLanguage>[0], names: typeof LANGUAGE_NAMES) =>
  API.ResolvedLanguage>('walkthrough.language');
export const resolveLanguage: typeof API.resolveLanguage = value => resolve(value, LANGUAGE_NAMES);
export const normalizeLanguage: typeof API.normalizeLanguage = value => resolveLanguage(value).language;
export const languageName: typeof API.languageName = language => LANGUAGE_NAMES[language] ?? LANGUAGE_NAMES[DEFAULT_LANGUAGE];
export const __testing: typeof API.__testing = { LANGUAGE_NAMES };

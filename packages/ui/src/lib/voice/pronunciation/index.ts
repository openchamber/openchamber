import { ar } from './ar';
import { cs } from './cs';
import { de } from './de';
import { el } from './el';
import { en } from './en';
import { es } from './es';
import { fr } from './fr';
import { he } from './he';
import { hi } from './hi';
import { it } from './it';
import { ja } from './ja';
import { ko } from './ko';
import { nl } from './nl';
import { pl } from './pl';
import { pt } from './pt';
import { ru } from './ru';
import { sv } from './sv';
import { th } from './th';
import { tr } from './tr';
import { uk } from './uk';
import { zh } from './zh';
import { speechLanguage } from './language';
import { readTokens } from './read';
import type { Pronunciation } from './types';

const languages = new Map<string, Pronunciation>(Object.entries({
    ar, cs, de, el, en, es, fr, he, hi, it, ja, ko, nl, pl, pt, ru, sv, th, tr, uk, zh,
}));

export function verbalize(text: string, localModel?: string) {
    if (!/[\p{Nd}A-Z]/u.test(text)) return text;
    const hint = /^(?:piper|kokoro|holos)-([a-z]{2})[_-]/.exec(localModel ?? '')?.[1]
        ?? (globalThis.document?.documentElement.lang || globalThis.navigator?.language)?.split('-')[0];
    const language = speechLanguage(text, hint);
    if (!language) return text;
    const rules = languages.get(language);
    return rules ? readTokens(text, language, rules) : text;
}

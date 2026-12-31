import type { ModelJson } from './schema.js';
export declare const DEFAULT_LANGUAGE = "en";
declare const LANGUAGE_NAMES: {
    en: string;
    de: string;
    fr: string;
    nl: string;
    'zh-CN': string;
    'zh-TW': string;
    uk: string;
    es: string;
    'pt-BR': string;
    ko: string;
    pl: string;
    ja: string;
    tr: string;
    ar: string;
    he: string;
    it: string;
    gl: string;
};
export type Language = keyof typeof LANGUAGE_NAMES;
export interface ResolvedLanguage {
    language: Language;
    fallback: boolean;
}
export declare function resolveLanguage(value: ModelJson | undefined): ResolvedLanguage;
export declare function normalizeLanguage(value: ModelJson | undefined): Language;
export declare function languageName(language: Language): string;
export declare const __testing: {
    LANGUAGE_NAMES: {
        en: string;
        de: string;
        fr: string;
        nl: string;
        'zh-CN': string;
        'zh-TW': string;
        uk: string;
        es: string;
        'pt-BR': string;
        ko: string;
        pl: string;
        ja: string;
        tr: string;
        ar: string;
        he: string;
        it: string;
        gl: string;
    };
};
export {};

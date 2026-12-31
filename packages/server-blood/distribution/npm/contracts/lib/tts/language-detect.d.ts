import type { SayVoice } from './capability-runtime.js';
type Script = 'hangul' | 'kana' | 'han' | 'cyrillic' | 'greek' | 'arabic' | 'hebrew' | 'thai' | 'devanagari' | 'latin';
export interface DetectedTextLanguage {
    language: string;
    script: Script;
    latinEvidence?: { words: number; matches: number; marked: boolean };
}
export declare function detectTextLanguage(text: string): DetectedTextLanguage;
export declare function pickVoiceForLanguage(language: string, voices: ReadonlyArray<SayVoice>): string | null;
export declare function languageOfLocale(locale: string | null | undefined): string | null;
export {};

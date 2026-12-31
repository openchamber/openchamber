export type KokoroLexicon = Map<string, number[]>;
export type KokoroTokens = Set<number>;
export declare function loadKokoroTokens(file: string): KokoroTokens;
export declare function loadKokoroLexicon(files: string[], tokens: KokoroTokens): KokoroLexicon;
export declare function kokoroPhonemes(text: string, voice: string, tokens: KokoroTokens, lexicon: KokoroLexicon | null): number[][];

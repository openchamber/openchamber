interface TtsFilePair {
    model: string;
    tokens: string;
}
export type SherpaTtsConfig<LexiconRole extends string> = {
    modelDir: string;
    numThreads?: number;
} & ({
    type: 'vits';
    files: TtsFilePair;
} | {
    type?: 'kokoro';
    multilingual?: boolean;
    files: TtsFilePair & {
        voices: string;
    } & Record<LexiconRole, string>;
    lexicon?: LexiconRole[] | undefined;
});
export interface SherpaTtsOptions {
    speakerId?: unknown;
    speed?: unknown;
}
interface OfflineTts {
    generate(request: {
        text: string;
        generationConfig: {
            phonemeCodepoints: number[][];
            sid: number;
            speed: number;
        };
        enableExternalBuffer: boolean;
    }): {
        samples?: unknown;
        sampleRate?: unknown;
    } | null | undefined;
    sampleRate?: unknown;
    lang?: unknown;
    free?(): void;
}
export declare class SherpaTtsEngine<LexiconRole extends string> {
    tts: OfflineTts;
    phonemize: (text: string, speaker: number) => number[][];
    private readonly multilingual;
    constructor(config: SherpaTtsConfig<LexiconRole>);
    synthesize(text: string, options?: SherpaTtsOptions): {
        pcm16: Buffer<ArrayBuffer>;
        sampleRate: number;
    };
    free(): void;
}
export {};

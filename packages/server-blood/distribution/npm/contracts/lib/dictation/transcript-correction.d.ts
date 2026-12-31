export declare const CORRECTION_TIMEOUT_MS = 10000;
export interface CorrectionOptions {
    language?: unknown;
}
export interface CorrectionGeneration {
    system: string;
    prompt: string;
    timeoutMs: number;
    signal: AbortSignal;
    onOverflow: 'error';
}
export interface TranscriptCorrectorDependencies {
    generate: (args: CorrectionGeneration) => Promise<{
        text: string;
    }>;
    timeoutMs?: number;
}
export declare function createTranscriptCorrector({ generate, timeoutMs }: TranscriptCorrectorDependencies): (text: string, { language }?: CorrectionOptions) => Promise<string>;
export declare function isPlausibleCorrection(original: string, corrected: string): boolean;

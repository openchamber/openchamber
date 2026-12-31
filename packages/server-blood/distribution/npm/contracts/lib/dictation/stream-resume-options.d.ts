import type { DictationStartOptions } from './stream-manager.js';
export declare function resumeOptionsOf(startOptions: DictationStartOptions): {
    provider: string;
    localModel: {} | null;
    localVocabulary: {} | null;
    openaiModel: {} | null;
    openaiBaseUrl: {} | null;
    openaiEndpointPath: {} | null;
    openaiKeyProvider: {} | null;
    openaiPrompt: string | null;
    opencodeModel: {} | null;
    opencodePrompt: string | null;
    language: {} | null;
    correct: boolean;
};
type ResumeOptions = ReturnType<typeof resumeOptionsOf>;
export declare function sameResumeOptions(a: ResumeOptions, b: ResumeOptions): boolean;
export {};

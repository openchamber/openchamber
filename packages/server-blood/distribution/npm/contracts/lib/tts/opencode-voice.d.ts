export declare class OpenCodeVoiceError extends Error {
    status: number;
    reasonCode?: string;
    constructor(message: string, status: number, reasonCode?: string);
}
export interface OpenCodeVoiceModel {
    id: string;
    name: string;
    provider: string;
    voices: string[];
}
export type OpenCodeVoiceModels = {
    status: 'ready';
    speech: OpenCodeVoiceModel[];
    transcription: OpenCodeVoiceModel[];
} | {
    status: 'unsupported' | 'enterprise' | 'external';
};
export declare const readOpenCodeVoiceModels: () => Promise<OpenCodeVoiceModels>;
export declare const parseOpenCodeVoiceModel: (value: string | undefined) => {
    providerID: string;
    id: string;
};
export declare const assertOpenCodeVoiceAllowed: () => void;
export interface OpenCodeSpeechOptions {
    model: string | undefined;
    text: string;
    voice?: string | undefined;
    signal: AbortSignal;
}
export declare const generateOpenCodeSpeech: ({ model, text, voice, signal }: OpenCodeSpeechOptions) => Promise<{
    buffer: Buffer<ArrayBuffer>;
    contentType: string;
}>;
export interface OpenCodeTranscriptionOptions {
    model: string | undefined;
    wav: Buffer;
    language?: string | undefined;
    prompt?: string | undefined;
    signal: AbortSignal;
}
export declare const transcribeWithOpenCode: ({ model, wav, language, prompt, signal }: OpenCodeTranscriptionOptions) => Promise<string>;

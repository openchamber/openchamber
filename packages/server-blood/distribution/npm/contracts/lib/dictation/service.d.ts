import { z } from 'zod';
import type { DictationSessionResult, DictationStartOptions } from './stream-manager.js';
export interface DictationStatusOptions {
    provider?: string | undefined;
    localModel?: string | undefined;
}
export interface SynthesizeSpeechOptions {
    text: string;
    model?: string | undefined;
    speakerId?: number | undefined;
    speed?: number | undefined;
    pitch?: number | undefined;
    language?: string | undefined;
    languageSample?: string | undefined;
    languageVoices?: z.infer<typeof languageVoicesSchema> | undefined;
}
export declare const languageVoicesSchema: z.ZodArray<z.ZodObject<{
    language: z.ZodString;
    model: z.ZodString;
    speakerId: z.ZodNumber;
}, z.core.$strip>>;
export declare function preferredSpeaker(input: z.infer<typeof languageVoicesSchema>, language: string): {
    language: string;
    model: string;
    speakerId: number;
} | undefined;
export declare function createDictationService({ modelsDir }: {
    modelsDir: string;
}): {
    createSttSession: (options?: DictationStartOptions) => Promise<DictationSessionResult>;
    synthesizeSpeech: ({ text, model, speakerId, speed, pitch, language, languageSample, languageVoices }: SynthesizeSpeechOptions) => Promise<{
        error: string;
        retryable: boolean;
        reasonCode: string;
        audio?: undefined;
        format?: undefined;
        modelId?: undefined;
        language?: undefined;
    } | {
        error?: undefined;
        retryable?: undefined;
        reasonCode?: undefined;
        audio: Buffer<ArrayBuffer> | (Uint8Array<ArrayBuffer> & Buffer<ArrayBufferLike>);
        format: string;
        modelId: string;
        language: string | null;
    }>;
    getStatus: (options?: DictationStatusOptions) => Promise<{
        provider: string;
        available: boolean;
        models: {
            id: string;
            description: string;
            downloadBytes: number | undefined;
            speakers: string[] | undefined;
            languages: string[] | undefined;
            installed: boolean;
            downloading: boolean;
            downloadProgress: number | null;
            downloadError: {} | null;
        }[];
        ttsModels: {
            id: string;
            description: string;
            downloadBytes: number | undefined;
            speakers: string[] | undefined;
            languages: string[] | undefined;
            installed: boolean;
            downloading: boolean;
            downloadProgress: number | null;
            downloadError: {} | null;
        }[];
        reasonCode?: undefined;
        error?: undefined;
        activeModel?: undefined;
    } | {
        provider: string;
        available: boolean;
        activeModel: string;
        models: {
            id: string;
            description: string;
            downloadBytes: number | undefined;
            speakers: string[] | undefined;
            languages: string[] | undefined;
            installed: boolean;
            downloading: boolean;
            downloadProgress: number | null;
            downloadError: {} | null;
        }[];
        ttsModels: {
            id: string;
            description: string;
            downloadBytes: number | undefined;
            speakers: string[] | undefined;
            languages: string[] | undefined;
            installed: boolean;
            downloading: boolean;
            downloadProgress: number | null;
            downloadError: {} | null;
        }[];
        reasonCode?: undefined;
        error?: undefined;
    } | {
        provider: string;
        available: boolean;
        reasonCode: string;
        activeModel: string;
        models: {
            id: string;
            description: string;
            downloadBytes: number | undefined;
            speakers: string[] | undefined;
            languages: string[] | undefined;
            installed: boolean;
            downloading: boolean;
            downloadProgress: number | null;
            downloadError: {} | null;
        }[];
        ttsModels: {
            id: string;
            description: string;
            downloadBytes: number | undefined;
            speakers: string[] | undefined;
            languages: string[] | undefined;
            installed: boolean;
            downloading: boolean;
            downloadProgress: number | null;
            downloadError: {} | null;
        }[];
        error?: undefined;
    } | {
        provider: string;
        available: boolean;
        reasonCode: string;
        error: {};
        activeModel: string;
        models: {
            id: string;
            description: string;
            downloadBytes: number | undefined;
            speakers: string[] | undefined;
            languages: string[] | undefined;
            installed: boolean;
            downloading: boolean;
            downloadProgress: number | null;
            downloadError: {} | null;
        }[];
        ttsModels: {
            id: string;
            description: string;
            downloadBytes: number | undefined;
            speakers: string[] | undefined;
            languages: string[] | undefined;
            installed: boolean;
            downloading: boolean;
            downloadProgress: number | null;
            downloadError: {} | null;
        }[];
    }>;
    requestModelDownload: (modelId: string | undefined, acceptedLicense?: string) => Promise<{
        ok: boolean;
        error: string;
        installed?: undefined;
    } | {
        error?: undefined;
        ok: boolean;
        installed: boolean;
    }>;
    deleteModel: (modelId: string | undefined) => Promise<{
        ok: boolean;
        error: string;
    } | {
        error?: undefined;
        ok: boolean;
    }>;
    shutdown: () => void;
};

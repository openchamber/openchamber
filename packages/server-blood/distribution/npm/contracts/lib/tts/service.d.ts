import type OpenAI from 'openai';
import type { SpeechCreateParams } from 'openai/resources/audio/speech';
export interface SpeechOptions {
    text: string;
    voice?: SpeechCreateParams['voice'];
    model?: SpeechCreateParams['model'];
    speed?: number;
    instructions?: string | undefined;
    apiKey?: string | undefined;
    providerKey?: string | undefined;
    baseURL?: string | undefined;
    endpointPath?: string | undefined;
}
export declare const TTS_VOICES: string[];
export declare class TTSService {
    _client: OpenAI | null;
    _lastApiKey: string | null;
    constructor();
    _getClient(): Promise<OpenAI | null>;
    isAvailable(): Promise<boolean>;
    generateSpeechStream(options: SpeechOptions): Promise<{
        buffer: Buffer<ArrayBuffer>;
        contentType: string;
    }>;
}
export declare const ttsService: TTSService;

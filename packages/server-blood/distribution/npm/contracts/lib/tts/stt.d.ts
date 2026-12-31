import { normalizeCustomOpenAIBaseURL } from './base-url.js';
import { normalizeEndpointPath } from './endpoint-path.js';
export interface TranscribeAudioOptions {
    audioBuffer: Buffer;
    mimeType: string;
    model: unknown;
    baseURL?: Parameters<typeof normalizeCustomOpenAIBaseURL>[0];
    apiKey?: unknown;
    providerKey?: string | undefined;
    language?: unknown;
    prompt?: string | undefined;
    endpointPath?: Parameters<typeof normalizeEndpointPath>[0];
}
export declare function transcribeAudio({ audioBuffer, mimeType, model, baseURL, apiKey, providerKey, language, prompt, endpointPath }: TranscribeAudioOptions): Promise<string>;

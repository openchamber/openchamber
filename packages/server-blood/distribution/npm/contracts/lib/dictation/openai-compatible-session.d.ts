import type { TranscribeAudioOptions } from '../tts/stt.js';
import { BufferedTranscriptionSession } from './buffered-session.js';
export interface OpenAICompatibleSessionConfig extends Pick<TranscribeAudioOptions, 'baseURL' | 'model' | 'apiKey' | 'language' | 'prompt' | 'endpointPath'> {
    baseURL: TranscribeAudioOptions['baseURL'];
    resolveProviderKey?: (() => Promise<string | undefined>) | undefined;
}
export declare class OpenAICompatibleTranscriptionSession extends BufferedTranscriptionSession {
    config: OpenAICompatibleSessionConfig;
    endpointPath: string | undefined;
    constructor(config: OpenAICompatibleSessionConfig);
    connect(): Promise<void>;
    protected transcribe(wav: Buffer): Promise<string>;
}

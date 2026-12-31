import { EventEmitter } from 'events';
interface OfflineStream {
    acceptWaveform(request: {
        samples: Float32Array;
        sampleRate: number;
    }): void;
    acceptWaveform(sampleRate: number, samples: Float32Array): void;
    setOption(name: string, value: string): void;
    free?(): void;
}
interface OfflineRecognizer {
    config?: {
        featConfig?: {
            sampleRate?: unknown;
        };
    };
    createStream(hotwords?: string): OfflineStream;
    decode(stream: OfflineStream): void;
    getResult(stream: OfflineStream): {
        text?: unknown;
    } | string | null | undefined;
    free?(): void;
}
export interface SherpaRecognizerConfig {
    contextual?: boolean;
    modelId?: string;
    type: string;
    modelDir: string;
    files: Record<string, string>;
    language?: string | undefined;
    numThreads?: number;
}
export interface PendingSegment {
    segmentId: string;
    previousSegmentId: string | null;
    pcm16: Buffer;
}
export declare class SherpaOfflineRecognizerEngine {
    private readonly tokens?;
    language: string;
    type: string;
    recognizer: OfflineRecognizer;
    sampleRate: number;
    constructor(config: SherpaRecognizerConfig);
    createStream(vocabulary?: string): OfflineStream;
    acceptWaveform(stream: OfflineStream, sampleRate: number, samples: Float32Array): void;
    decodePcm16(pcm16: Buffer, vocabulary?: string): string;
    free(): void;
}
export declare class SherpaSegmentTranscriptionSession extends EventEmitter {
    engine: Pick<SherpaOfflineRecognizerEngine, 'sampleRate' | 'decodePcm16'>;
    requiredSampleRate: number;
    connected: boolean;
    currentSegmentId: string | null;
    previousSegmentId: string | null;
    private chunks;
    private readonly vocabulary;
    constructor({ engine, vocabulary }: {
        engine: Pick<SherpaOfflineRecognizerEngine, 'sampleRate' | 'decodePcm16'>;
        vocabulary?: string | undefined;
    });
    connect(): Promise<void>;
    appendPcm16(chunk: Buffer): void;
    takePendingSegment(): PendingSegment | null;
    decodeSegment(pending: Pick<PendingSegment, 'segmentId' | 'pcm16'>): void;
    commit(): void;
    clear(): void;
    close(): void;
}
export {};

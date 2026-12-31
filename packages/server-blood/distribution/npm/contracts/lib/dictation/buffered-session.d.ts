import { EventEmitter } from 'events';
export interface BufferedSessionEvents {
    committed: [payload: {
        segmentId: string;
        previousSegmentId: string | null;
    }];
    transcript: [payload: {
        segmentId: string;
        transcript: string;
        isFinal: boolean;
    }];
    error: [error: Error];
}
export declare abstract class BufferedTranscriptionSession extends EventEmitter<BufferedSessionEvents> {
    requiredSampleRate: number;
    connected: boolean;
    segmentId: string;
    previousSegmentId: string | null;
    private chunks;
    abstract connect(): Promise<void>;
    protected abstract transcribe(wav: Buffer): Promise<string>;
    appendPcm16(chunk: Buffer): void;
    commit(): void;
    clear(): void;
    close(): void;
}

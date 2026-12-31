import { EventEmitter } from 'events';
import type { DictationSessionResult, StreamingTranscriptionSession } from './stream-manager.js';
type PendingOperation = {
    type: 'append';
    audio: Buffer;
} | {
    type: 'clear';
} | {
    type: 'commit';
};
type PendingSessionEvents = {
    committed: [payload: {
        segmentId: unknown;
    }];
    transcript: [payload: {
        segmentId: unknown;
        transcript: unknown;
        isFinal: unknown;
    }];
    error: [cause: unknown];
};
export declare class PendingTranscriptionSession extends EventEmitter<PendingSessionEvents> {
    requiredSampleRate: number;
    startupTimeoutMs: number;
    session: StreamingTranscriptionSession | null;
    closed: boolean;
    operations: PendingOperation[];
    constructor({ connect }: {
        connect: () => Promise<DictationSessionResult>;
    });
    initialize(connection: Promise<DictationSessionResult>): Promise<void>;
    closeLateSession(result: DictationSessionResult | null | undefined): void;
    appendPcm16(audio: Buffer): void;
    commit(): void;
    clear(): void;
    close(): void;
}
export {};

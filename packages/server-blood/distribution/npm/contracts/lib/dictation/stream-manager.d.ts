import { Pcm16MonoResampler } from './audio.js';
import { resumeOptionsOf } from './stream-resume-options.js';
import type { CorrectionOptions } from './transcript-correction.js';
export interface DictationStartOptions {
    provider?: unknown;
    language?: unknown;
    localModel?: unknown;
    localVocabulary?: unknown;
    openaiCompatible?: unknown;
    opencode?: unknown;
    correct?: unknown;
}
export interface StreamingTranscriptionSession {
    requiredSampleRate: number;
    startupTimeoutMs?: number;
    appendPcm16: (audio: Buffer) => void;
    commit: () => void;
    clear: () => void;
    close: () => void;
    on(event: 'committed', listener: (payload: {
        segmentId: unknown;
    }) => void): void;
    on(event: 'transcript', listener: (payload: {
        segmentId: unknown;
        transcript: unknown;
        isFinal: unknown;
    }) => void): void;
    on(event: 'error', listener: (cause: unknown) => void): void;
}
export interface DictationSessionResult {
    session?: StreamingTranscriptionSession;
    error?: unknown;
    retryable?: boolean;
    reasonCode?: string;
}
export type DictationStreamMessage = {
    type: 'ack';
    payload: {
        dictationId: string;
        ackSeq: number;
    };
} | {
    type: 'partial' | 'final';
    payload: {
        dictationId: string;
        text: string;
    };
} | {
    type: 'finish_accepted';
    payload: {
        dictationId: string;
        timeoutMs: number;
    };
} | {
    type: 'error';
    payload: {
        dictationId: string;
        error: unknown;
        retryable: boolean;
        reasonCode?: string;
    };
};
export interface DictationStreamManagerOptions {
    emit: (message: DictationStreamMessage) => void;
    createSttSession: (options: DictationStartOptions) => Promise<DictationSessionResult | null | undefined>;
    correctTranscript?: (text: string, options: CorrectionOptions) => Promise<string>;
    finalTimeoutMs?: number;
    segmentMinSeconds?: number;
    segmentMaxSeconds?: number;
    idleReleaseMs?: number;
}
export interface DictationStreamState {
    inputFormat: string;
    resumeOptions: ReturnType<typeof resumeOptionsOf>;
    stt: StreamingTranscriptionSession;
    outputRate: number;
    resampler: Pcm16MonoResampler | null;
    receivedChunks: Map<number, Buffer>;
    nextSeqToForward: number;
    ackSeq: number;
    segmentMinBytes: number;
    segmentMaxBytes: number;
    pauseFrameSamples: number;
    recentChunkFloors: number[];
    loudestRms: number;
    quietRunFrames: number;
    bytesSinceCommit: number;
    peakSinceCommit: number;
    committedSegmentIds: unknown[];
    transcriptsBySegmentId: Map<unknown, unknown>;
    finalTranscriptSegmentIds: Set<unknown>;
    pendingCommits: number;
    pendingCommitBytes: number[];
    pendingAudioBySegmentId: Map<unknown, number>;
    finishRequested: boolean;
    finishSealed: boolean;
    finalSeq: number | null;
    finalTimeout: ReturnType<typeof setTimeout> | null;
    idleTimer: ReturnType<typeof setTimeout>;
    correction: CorrectionOptions | null;
    correcting: boolean;
}
export declare class DictationStreamManager {
    emit: DictationStreamManagerOptions['emit'];
    createSttSession: DictationStreamManagerOptions['createSttSession'];
    correctTranscript: NonNullable<DictationStreamManagerOptions['correctTranscript']> | null;
    finalTimeoutMs: number;
    segmentMinSeconds: number | undefined;
    segmentMaxSeconds: number | undefined;
    idleReleaseMs: number;
    streams: Map<string, DictationStreamState>;
    starting: Map<string, {
        format: string;
        resumeOptions: ReturnType<typeof resumeOptionsOf>;
    }>;
    constructor({ emit, createSttSession, correctTranscript, finalTimeoutMs, segmentMinSeconds, segmentMaxSeconds, idleReleaseMs }: DictationStreamManagerOptions);
    cleanupAll(): void;
    resumeStream(dictationId: string, format: string, startOptions: DictationStartOptions): boolean;
    handleStart(dictationId: string, format: string, startOptions?: DictationStartOptions): Promise<void>;
    handleChunk({ dictationId, seq, audioBase64 }: {
        dictationId: string;
        seq: number;
        audioBase64: string;
    }): void;
    handleFinish(dictationId: string, finalSeq: number): void;
    handleCancel(dictationId: string): void;
    emitAck(dictationId: string, ackSeq: number): void;
    failStream(dictationId: string, error: DictationSessionResult['error'], retryable: boolean, reasonCode?: string): void;
    failAndCleanupStream(dictationId: string, error: DictationSessionResult['error'], retryable: boolean, reasonCode?: string): void;
    releaseIdleStream(dictationId: string): void;
    cleanupStream(dictationId: string): void;
    estimateFinalizationTimeout(state: DictationStreamState): number;
    forwardAudio(state: DictationStreamState, pcm16: Buffer): void;
    appendToSegment(state: DictationStreamState, pcm16: Buffer): void;
    endSegment(state: DictationStreamState): void;
    commitSegment(state: DictationStreamState, segmentBytes: number): void;
    maybeSealStreamFinish(dictationId: string): void;
    dropUncommittedNonFinalTranscripts(state: DictationStreamState): void;
    maybeFinalizeStream(dictationId: string): void;
}

import type { ChildProcess } from 'child_process';
import { EventEmitter } from 'events';
import type { WorkerMessage } from './worker-protocol.js';
type WorkerResponseResult = Extract<WorkerMessage, {
    type: 'response';
}>['result'];
interface PendingRequest {
    resolve: (result: WorkerResponseResult) => void;
    reject: (error: Error) => void;
    timeout: ReturnType<typeof setTimeout> | undefined;
}
type WorkerInput = {
    type: 'tts.english';
    text: string;
} | {
    type: 'tts.synthesize';
    modelsDir: string;
    modelId: string;
    text: string;
    speakerId?: number | undefined;
    speed?: number | undefined;
    pitch?: number | undefined;
} | ({
    type: 'session.create';
    sessionId: string;
} & LocalModelConfig) | {
    type: 'session.append';
    sessionId: string;
    audio: Buffer;
} | {
    type: 'session.commit' | 'session.clear' | 'session.close';
    sessionId: string;
};
export interface LocalModelConfig {
    vocabulary?: string | undefined;
    modelDir: string;
    modelId: string;
    language?: unknown;
}
export declare class DictationWorkerClient {
    requestTimeoutMs: number;
    idleTtlMs: number;
    pendingRequests: Map<string, PendingRequest>;
    sessionEmitters: Map<string, EventEmitter>;
    worker: ChildProcess | null;
    stderrTail: string;
    inFlightRequests: number;
    idleTimer: ReturnType<typeof setTimeout> | null;
    constructor(options?: {
        requestTimeoutMs?: number;
        idleTtlMs?: number;
    });
    pronounceEnglish(text: string): Promise<string>;
    synthesizeSpeech(params: Omit<Extract<WorkerInput, {
        type: 'tts.synthesize';
    }>, 'type'>): Promise<{
        audio: Buffer<ArrayBuffer> | (Uint8Array<ArrayBuffer> & Buffer<ArrayBufferLike>);
        format: string;
    }>;
    createSession({ modelDir, modelId, language, vocabulary }: LocalModelConfig, emitter: EventEmitter): Promise<{
        sessionId: `${string}-${string}-${string}-${string}-${string}`;
        requiredSampleRate: number;
    }>;
    appendSessionAudio(sessionId: string, audio: Buffer): void;
    commitSession(sessionId: string): void;
    clearSession(sessionId: string): void;
    closeSession(sessionId: string): void;
    shutdown(): void;
    sendRequest(input: WorkerInput, options?: {
        timeoutMs?: number;
    }): Promise<WorkerResponseResult>;
    liveWorker(): ChildProcess | null;
    sessionWorker(): ChildProcess | null;
    ensureWorker(): ChildProcess;
    handleWorkerMessage<Raw>(raw: Raw): void;
    dispatchWorkerMessage(message: WorkerMessage): void;
    handleWorkerExit(worker: ChildProcess, code: number | null, signal: NodeJS.Signals | null): void;
    rejectAllPending(error: Error): void;
    emitSessionError<Cause>(sessionId: string, error: Cause): void;
    scheduleIdleShutdownIfReady(): void;
    clearIdleTimer(): void;
}
export declare class WorkerBackedTranscriptionSession extends EventEmitter {
    client: DictationWorkerClient;
    modelConfig: LocalModelConfig;
    requiredSampleRate: number;
    connectedSessionId: string | null;
    connecting: Promise<void> | null;
    constructor(client: DictationWorkerClient, modelConfig: LocalModelConfig);
    connect(): Promise<void>;
    appendPcm16(pcm16le: Buffer): void;
    commit(): void;
    clear(): void;
    close(): void;
}
export {};

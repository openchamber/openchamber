import { BufferedTranscriptionSession } from './buffered-session.js';
export interface OpenCodeSessionConfig {
    model: string;
    language?: string | undefined;
    prompt?: string | undefined;
}
export declare class OpenCodeTranscriptionSession extends BufferedTranscriptionSession {
    private readonly config;
    private readonly closed;
    constructor(config: OpenCodeSessionConfig);
    connect(): Promise<void>;
    protected transcribe(wav: Buffer): Promise<string>;
    close(): void;
}

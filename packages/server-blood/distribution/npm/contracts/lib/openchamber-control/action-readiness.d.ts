import type { TerminalRead } from '../terminal/runtime.js';
export declare const extractRunUrl: (output: string) => string | null;
export type ProbeUrl = (url: string, signal: AbortSignal | undefined) => Promise<number | null>;
export declare const probeUrl: ProbeUrl;
export declare const configuredAddress: (value: string | null) => string | null;
export type RunReadiness = {
    state: 'ready';
    url: string;
    httpStatus: number;
} | {
    state: 'exited';
    url: string | null;
    httpStatus: number | null;
    exitCode: number | null;
} | {
    state: 'starting';
    url: string | null;
    httpStatus: number | null;
} | {
    state: 'no-address';
};
export interface ReadinessWait {
    readTerminal: (sessionId: string, options?: {
        maxBytes?: number;
    }) => TerminalRead | null;
    probe: ProbeUrl;
    limitMs: number;
    pollMs: number;
}
export declare const waitForRun: ({ readTerminal, probe, limitMs, pollMs }: ReadinessWait, terminalId: string, { url: configuredUrl, waitForExit, signal }: {
    url: string | null;
    waitForExit: boolean;
    signal: AbortSignal | undefined;
}) => Promise<RunReadiness | null>;

import type { Response } from '../shared/http-contracts.js';
export interface UpstreamReadOptions {
    res?: Pick<Response, 'writableEnded' | 'destroyed' | 'once' | 'off'> | null;
    timeoutMs: number;
}
export declare const createUpstreamReadSignal: ({ res, timeoutMs }: UpstreamReadOptions) => AbortSignal;

import type { BrowserProviderContext } from '@openchamber/sdk';
import type { UploadTicket } from './uploads.js';
export interface BrowserControlOptions {
    timeoutMs?: number;
    signal?: AbortSignal | undefined;
    context?: BrowserProviderContext;
}
export interface BrowserControlParameters {
    tabId?: string;
    url?: string;
    viewport?: 'mobile' | 'tablet' | 'desktop' | 'fill';
    label?: string;
    ref?: string;
    selector?: string;
    text?: string;
    to?: string;
    toSelector?: string;
    dialog?: 'accept' | 'dismiss';
    value?: string;
    submit?: boolean;
    direction?: 'up' | 'down' | 'top' | 'bottom';
    key?: string;
    accept?: boolean;
    gone?: boolean;
    timeoutMs?: number;
    upload?: UploadTicket;
}
export interface BrowserControlRequest {
    requestId: string;
    action: string;
    parameters: BrowserControlParameters;
    context: BrowserProviderContext;
    timeoutMs: number;
}
export interface BrowserControlResult {
    ok: boolean;
    data?: unknown;
    error?: string;
}
export interface BrowserControlBrokerOptions {
    emitRequest: (request: BrowserControlRequest) => number;
    connectedClientCount?: () => number;
    createId?: () => string;
    setTimer?: (callback: () => void, timeout: number) => ReturnType<typeof setTimeout>;
    clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
}
export declare class BrowserControlError extends Error {
    status: number;
    constructor(message: string, status?: number);
}
export declare const createBrowserControlBroker: ({ emitRequest, connectedClientCount, createId, setTimer, clearTimer, }: BrowserControlBrokerOptions) => {
    readonly pendingCount: number;
    request(action: string, parameters?: BrowserControlParameters, { timeoutMs, signal, context }?: BrowserControlOptions): Promise<BrowserControlResult['data']>;
    matchesView(requestId: string, sessionId: string, action: string): boolean;
    claim(requestId: string): boolean;
    resolve(requestId: string, result: BrowserControlResult | null): boolean;
    rejectAll(message: string): void;
};

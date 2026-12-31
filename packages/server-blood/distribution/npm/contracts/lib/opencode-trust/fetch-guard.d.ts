import type { OpenCodeTrust, SessionDirectoryOptions } from './contracts.js';
export declare const noticeWhenSent: (init: RequestInit, notice: () => void) => RequestInit;
export declare const guardOpenCodeFetch: ({ fetchImpl, openCodeTrust, buildOpenCodeUrl, getOpenCodeAuthHeaders }: SessionDirectoryOptions & {
    openCodeTrust: OpenCodeTrust;
}) => typeof fetch;

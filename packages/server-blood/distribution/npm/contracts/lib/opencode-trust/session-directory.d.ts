import type { SessionDirectoryOptions, SessionDirectoryResolver } from './contracts.js';
export declare const createSessionDirectoryResolver: ({ fetchImpl, buildOpenCodeUrl, getOpenCodeAuthHeaders, now }: SessionDirectoryOptions) => SessionDirectoryResolver;

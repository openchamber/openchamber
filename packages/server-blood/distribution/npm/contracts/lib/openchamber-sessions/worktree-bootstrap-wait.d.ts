import { getWorktreeBootstrapStatus as getWorktreeBootstrapStatusDefault, waitForActiveWorktreeBootstrap as waitForActiveWorktreeBootstrapDefault } from '../git/index.js';
import type { BootstrapStore } from '../git/service-contracts.js';
export declare const WORKTREE_CHECKOUT_TIMEOUT_MS: number;
export declare const createWorktreeBootstrapWaiter: ({ buildOpenCodeUrl, getOpenCodeAuthHeaders, disposeWorktreeInstance, getWorktreeBootstrapStatus, waitForActiveWorktreeBootstrap, bootstrapTimeoutMs, setupTimeoutMs, }: {
    buildOpenCodeUrl: (endpoint: string, prefix: string) => string;
    getOpenCodeAuthHeaders: () => HeadersInit | undefined;
    disposeWorktreeInstance?: ((directory: string) => Promise<void>) | undefined;
    getWorktreeBootstrapStatus?: typeof getWorktreeBootstrapStatusDefault;
    waitForActiveWorktreeBootstrap?: typeof waitForActiveWorktreeBootstrapDefault;
    bootstrapTimeoutMs: number;
    setupTimeoutMs: number;
}) => ({ directory, bootstrapStore }: {
    directory: string;
    bootstrapStore: BootstrapStore;
}) => Promise<{
    setupStillRunning: boolean;
}>;

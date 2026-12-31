import type { OpenCodeLifecycleState } from './lifecycle.js';
export declare const resolveManagedOpenCodePort: (requestedPort: number, hostname?: string) => Promise<number>;
export declare const waitForManagedPortRelease: (port: number | null, timeoutMs: number, hostname: string) => Promise<boolean>;
export interface OpenCodeNetworkDependencies {
    state: Pick<OpenCodeLifecycleState, 'openCodePort' | 'openCodeBaseUrl'>;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    configuredOpenCodeHostname?: string | undefined;
}
export declare const createOpenCodeNetworkRuntime: (deps: OpenCodeNetworkDependencies) => {
    waitForReady: (url: string, timeoutMs?: number) => Promise<boolean>;
    normalizeApiPrefix: (prefix?: string | null) => string;
    buildOpenCodeUrl: (path: string, prefixOverride?: string | null) => string;
};

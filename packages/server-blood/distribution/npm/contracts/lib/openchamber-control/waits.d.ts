import type { ControlInput } from './contracts.js';
import type { createExtensionWaitsRuntime } from '../extension-waits/runtime.js';
import type { createPrWatchRuntime } from '../pr-watch/runtime.js';
import type { createWatchRuntime } from '../watch/runtime.js';
import type { createUsageReadAction } from './usage-read.js';
export declare function dispatchWatch(runtime: Pick<ReturnType<typeof createWatchRuntime>, 'execute'>, owner: string,
    action: string, input: ControlInput, usage: ReturnType<typeof createUsageReadAction> | null,
    signal?: AbortSignal): ReturnType<ReturnType<typeof createWatchRuntime>['execute']>;
export interface WaitActionRequest {
    action: string;
    input: ControlInput;
    sessionID: string;
    extensionWaits: ReturnType<typeof createExtensionWaitsRuntime>;
    prWatch: ReturnType<typeof createPrWatchRuntime> | null;
    resolveDirectory: () => Promise<string | null>;
}
export declare const dispatchWait: ({ action, input, sessionID, extensionWaits, prWatch, resolveDirectory }: Omit<WaitActionRequest, 'extensionWaits'> & {
    extensionWaits: WaitActionRequest['extensionWaits'] | null;
}) => Promise<import("../pr-watch/runtime.js").PrWatchStartResult | import("../pr-watch/runtime.js").PrWatchStopResult | {
    waiting: import("../extension-waits/public-wait.js").PublicWait;
    next: string;
} | {
    sources: (import("../extension-waits/runtime.js").PublicWaitSource | {
        source: string;
        extension: string;
        title: string;
        description: string;
        params: {
            url: {
                type: string;
                description: string;
                required: boolean;
            };
        };
    })[];
    waiting: (import("../pr-watch/runtime.js").PublicPrWait | import("../extension-waits/public-wait.js").PublicWait)[];
    stopped?: undefined;
} | {
    sources?: undefined;
    waiting: (import("../pr-watch/runtime.js").PublicPrWait | import("../extension-waits/public-wait.js").PublicWait)[];
    stopped: number;
}>;
export declare const runWaitAction: (request: WaitActionRequest) => Promise<import("../pr-watch/runtime.js").PrWatchStartResult | {
    waiting: import("../extension-waits/public-wait.js").PublicWait;
    next: string;
} | {
    sources: (import("../extension-waits/runtime.js").PublicWaitSource | {
        source: string;
        extension: string;
        title: string;
        description: string;
        params: {
            url: {
                type: string;
                description: string;
                required: boolean;
            };
        };
    })[];
    waiting: (import("../pr-watch/runtime.js").PublicPrWait | import("../extension-waits/public-wait.js").PublicWait)[];
    stopped?: undefined;
} | {
    sources?: undefined;
    waiting: (import("../pr-watch/runtime.js").PublicPrWait | import("../extension-waits/public-wait.js").PublicWait)[];
    stopped: number;
}>;

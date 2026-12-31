import type { TunnelController, TunnelStartContext } from '../contracts.js';
import type { TunnelStartRequest } from '../types.js';
export declare const ngrokTunnelProviderCapabilities: {
    provider: string;
    defaults: {
        mode: string;
        optionDefaults: {};
    };
    modes: {
        key: string;
        label: string;
        intent: string;
        requires: never[];
        supports: string[];
        stability: string;
    }[];
};
export declare function createNgrokTunnelProvider(): {
    id: string;
    capabilities: {
        provider: string;
        defaults: {
            mode: string;
            optionDefaults: {};
        };
        modes: {
            key: string;
            label: string;
            intent: string;
            requires: never[];
            supports: string[];
            stability: string;
        }[];
    };
    checkAvailability: () => Promise<{
        dependency: string;
        installCommand: string;
        installUrl: string;
        platform: "darwin" | "linux" | "win32";
        message: string;
        available: true;
        path: string;
        version: string | null;
    } | {
        dependency: string;
        installCommand: string;
        installUrl: string;
        platform: "darwin" | "linux" | "win32";
        message: string;
        available: false;
        path: string | null;
        version: null;
    }>;
    diagnose: () => Promise<{
        providerChecks: {
            id: string;
            label: string;
            status: string;
            detail: string;
        }[];
        modes: {
            mode: string;
            checks: {
                id: string;
                label: string;
                status: string;
                detail: string;
            }[];
            summary: {
                ready: boolean;
                failures: number;
                warnings: number;
            };
            ready: boolean;
            blockers: string[];
        }[];
    }>;
    start: (request: Pick<TunnelStartRequest, 'mode'>, context?: Partial<TunnelStartContext>) => Promise<{
        mode: string;
        stop: () => void;
        getPublicUrl: () => string | null;
    }>;
    stop: (controller?: TunnelController | null) => void;
    resolvePublicUrl: (controller?: TunnelController | null) => string | null;
    getMetadata: () => null;
};

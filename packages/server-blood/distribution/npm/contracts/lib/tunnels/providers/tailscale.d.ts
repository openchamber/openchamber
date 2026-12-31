export interface TailscaleStartRequest {
    mode: string;
    httpsPort?: number | undefined;
}
export interface TailscaleStartContext {
    activePort?: number | null;
}
export interface TailscaleController {
    stop?: () => void;
    getPublicUrl?: () => string | null;
}
export declare const tailscaleTunnelProviderCapabilities: {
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
        httpsPorts: number[];
        stability: string;
    }[];
};
export declare function createTailscaleTunnelProvider(): {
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
            httpsPorts: number[];
            stability: string;
        }[];
    };
    checkAvailability: () => Promise<{
        dependency: string;
        installCommand: string;
        installUrl: string;
        platform: "darwin" | "linux" | "win32";
        message: string;
        available: boolean;
        path: null;
        version: null;
    } | {
        dependency: string;
        installCommand: string;
        installUrl: string;
        platform: "darwin" | "linux" | "win32";
        message: string;
        available: boolean;
        path: string;
        version: string | null;
    }>;
    diagnose: () => Promise<{
        providerChecks: {
            id: string;
            label: string;
            status: string;
            detail: string | null;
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
    start: (request: TailscaleStartRequest, context?: TailscaleStartContext) => Promise<{
        mode: string;
        httpsPort: number | undefined;
        stop: () => void;
        getPublicUrl: () => string | null;
    }>;
    stop: (controller?: TailscaleController | null) => void;
    resolvePublicUrl: (controller?: TailscaleController | null) => string | null;
    getMetadata: () => null;
};

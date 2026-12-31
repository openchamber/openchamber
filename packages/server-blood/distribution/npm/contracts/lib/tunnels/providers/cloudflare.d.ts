import type { TunnelController, TunnelDoctorCheck, TunnelDoctorRequest, TunnelStartContext } from '../contracts.js';
import type { TunnelStartRequest } from '../types.js';
export type CloudflareStartRequest = Pick<TunnelStartRequest, 'mode'> & Partial<Pick<TunnelStartRequest, 'token' | 'hostname' | 'configPath'>>;
export declare const cloudflareTunnelProviderCapabilities: {
    provider: string;
    defaults: {
        mode: string;
        optionDefaults: {};
    };
    modes: {
        key: string;
        label: string;
        intent: string;
        requires: string[];
        supports: string[];
        stability: string;
    }[];
};
export declare function createCloudflareTunnelProvider(): {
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
            requires: string[];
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
    diagnose: (request?: Partial<TunnelDoctorRequest>) => Promise<{
        providerChecks: {
            id: string;
            label: string;
            status: string;
            detail: string;
        }[];
        modes: {
            mode: string;
            checks: TunnelDoctorCheck[];
            summary: {
                ready: boolean;
                failures: number;
                warnings: number;
            };
            ready: boolean;
            blockers: string[];
        }[];
    }>;
    start: (request: CloudflareStartRequest, context?: Partial<TunnelStartContext>) => Promise<{
        mode: string;
        stop: () => void;
        getPublicUrl: () => string | null;
    }>;
    stop: (controller?: TunnelController | null) => void;
    resolvePublicUrl: (controller?: TunnelController | null) => string | null;
    getMetadata: (controller?: TunnelController | null) => {
        configPath: string | null;
        resolvedHostname: string | null;
    };
};

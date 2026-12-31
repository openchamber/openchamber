import type { TunnelRoutesDependencies } from './routes.js';
import type { Application } from '../shared/http-contracts.js';
export type TunnelWiringDependencies = Omit<TunnelRoutesDependencies, 'tunnelService' | 'hasUiPassword' | 'getActivePort'>;
export declare const createTunnelWiringRuntime: (dependencies: TunnelWiringDependencies) => {
    initialize: (app: Application, initialPort: number, hasUiPassword: boolean) => {
        tunnelService: {
            start: (rawRequest: import("./types.js").TunnelStartInput, options?: Partial<import("./contracts.js").TunnelStartContext>) => Promise<{
                publicUrl: string;
                request: {
                    provider: string;
                    mode: string;
                    intent: string | undefined;
                    configPath: string | null | undefined;
                    token: string;
                    hostname: string;
                    httpsPort: number | undefined;
                };
                activeMode: string;
                provider: string;
                providerMetadata: import("./contracts.js").TunnelProviderMetadata | null;
            }>;
            stop: () => boolean;
            checkAvailability: (providerId: string) => Promise<import("./contracts.js").TunnelAvailability>;
            getPublicUrl: () => string | null;
            getProviderMetadata: () => import("./contracts.js").TunnelProviderMetadata | null;
            resolveActiveMode: () => string | null;
            resolveActiveProvider: () => string | null;
        };
        startTunnelWithNormalizedRequest: (...args: Parameters<({ provider, mode, intent, hostname, token, configPath, httpsPort, selectedPresetId, selectedPresetName, }: import("./routes.js").NormalizedTunnelRouteRequest) => Promise<{
            publicUrl: string;
            mode: string;
            provider: string;
            providerMetadata: import("./contracts.js").TunnelProviderMetadata | null;
        }>>) => Promise<{
            publicUrl: string;
            mode: string;
            provider: string;
            providerMetadata: import("./contracts.js").TunnelProviderMetadata | null;
        }>;
        getActivePort: () => number;
        setActivePort: (value: number) => void;
    };
};

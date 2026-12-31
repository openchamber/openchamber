import type { TunnelController, TunnelProvider, TunnelStartContext } from './contracts.js';
import type { TunnelStartInput } from './types.js';
interface TunnelServiceDependencies {
    registry: {
        get: (provider: string | undefined) => TunnelProvider | null;
    };
    getController: () => TunnelController | null;
    setController: (controller: TunnelController | null) => void;
    getActivePort: () => number | null;
    onQuickTunnelWarning?: () => void;
}
export declare function createTunnelService({ registry, getController, setController, getActivePort, onQuickTunnelWarning, }: TunnelServiceDependencies): {
    start: (rawRequest: TunnelStartInput, options?: Partial<TunnelStartContext>) => Promise<{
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
export {};

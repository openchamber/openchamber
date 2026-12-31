import type { TunnelProvider } from './contracts.js';
export declare function createTunnelProviderRegistry(initialProviders: TunnelProvider[]): {
    get: (providerId: string | undefined) => TunnelProvider | null;
    listCapabilities: () => {
        provider: string;
        modes: import("./types.js").TunnelModeDescriptor[];
    }[];
};

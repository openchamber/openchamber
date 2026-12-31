import type { TunnelAvailability } from './tunnel-process-contracts.js';
interface LocalCloudflareOptions {
    configPath?: string | null | undefined;
    hostname?: string | null | undefined;
}
export declare function checkCloudflaredAvailable(): Promise<TunnelAvailability>;
export declare const normalizeCloudflareTunnelHostname: (value: string | null | undefined) => string | null;
export declare const checkCloudflareApiReachability: () => Promise<{
    reachable: boolean;
    status: number;
    error: null;
} | {
    reachable: boolean;
    status: null;
    error: string;
}>;
export declare function inspectManagedLocalCloudflareConfig({ configPath, hostname }?: LocalCloudflareOptions): {
    ok: boolean;
    effectiveConfigPath: string;
    resolvedHostname: null;
    error: string;
} | {
    ok: boolean;
    effectiveConfigPath: string;
    resolvedHostname: string;
    error: null;
};
export declare function startCloudflareQuickTunnel({ originUrl }: {
    originUrl: string;
    port?: number | null | undefined;
}): Promise<{
    mode: string;
    stop: () => void;
    getPublicUrl: () => string | null;
}>;
export declare function startCloudflareManagedRemoteTunnel({ token, hostname, tokenFilePath }: {
    token?: string | null | undefined;
    hostname?: string | null | undefined;
    tokenFilePath?: string | null | undefined;
}): Promise<{
    mode: string;
    stop: () => void;
    getPublicUrl: () => string;
}>;
export declare function startCloudflareManagedLocalTunnel({ configPath, hostname }: LocalCloudflareOptions): Promise<{
    mode: string;
    stop: () => void;
    getPublicUrl: () => string;
    getResolvedHostname: () => string;
    getEffectiveConfigPath: () => string;
}>;
export declare function printTunnelWarning(): void;
export {};

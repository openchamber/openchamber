import type { TunnelAvailability } from './tunnel-process-contracts.js';
interface NgrokTunnel {
    proto?: unknown;
    public_url?: unknown;
    config?: unknown;
}
export declare function checkNgrokAvailable(): Promise<TunnelAvailability>;
export declare function checkNgrokAuthtokenConfigured(ngrokPath?: string | null): Promise<{
    configured: boolean;
    detail: string;
}>;
export declare const checkNgrokApiReachability: () => Promise<{
    reachable: boolean;
    status: number;
    error: null;
} | {
    reachable: boolean;
    status: null;
    error: string;
}>;
export declare function extractNgrokPublicUrlFromText(text: string): string | null;
export declare const summarizeNgrokOutput: (lines: string[]) => string;
export declare const ngrokPublicUrlFor: (tunnels: NgrokTunnel[], port: number) => string | null;
export declare function startNgrokQuickTunnel({ port }: {
    port?: number | null | undefined;
}): Promise<{
    mode: string;
    stop: () => void;
    getPublicUrl: () => string | null;
}>;
export {};

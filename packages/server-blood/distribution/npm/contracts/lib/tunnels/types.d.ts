export interface TunnelStartInput {
    provider?: unknown;
    mode?: unknown;
    intent?: unknown;
    configPath?: unknown;
    token?: unknown;
    hostname?: unknown;
    httpsPort?: unknown;
}
export interface TunnelModeDescriptor {
    key: string;
    intent?: string;
    requires?: string[];
    httpsPorts?: number[];
}
export interface TunnelCapabilities {
    provider: string;
    modes: TunnelModeDescriptor[];
}
export declare const TUNNEL_PROVIDER_CLOUDFLARE = "cloudflare";
export declare const TUNNEL_PROVIDER_NGROK = "ngrok";
export declare const TUNNEL_PROVIDER_TAILSCALE = "tailscale";
export declare const TUNNEL_MODE_QUICK = "quick";
export declare const TUNNEL_MODE_MANAGED_REMOTE = "managed-remote";
export declare const TUNNEL_MODE_MANAGED_LOCAL = "managed-local";
export declare const TUNNEL_MODE_SERVE = "serve";
export declare const TUNNEL_MODE_FUNNEL = "funnel";
export declare const TUNNEL_INTENT_EPHEMERAL_PUBLIC = "ephemeral-public";
export declare const TUNNEL_INTENT_PERSISTENT_PUBLIC = "persistent-public";
export declare const TUNNEL_INTENT_PRIVATE_NETWORK = "private-network";
export declare class TunnelServiceError extends Error {
    code: string;
    details: {
        approvalUrl?: string;
    } | null;
    constructor(code: string, message: string, details?: {
        approvalUrl?: string;
    } | null);
}
export declare function isPathWithinDirectory(candidatePath: string, directoryPath: string, platform?: NodeJS.Platform): boolean;
export declare function resolveTunnelConfigPath(value: string, home?: string, platform?: NodeJS.Platform): string;
export declare function normalizeTunnelProvider(value: string | null | undefined): string;
export declare function normalizeTunnelMode(value: string | null | undefined): string;
export declare function normalizeOptionalPath(value: string | null | undefined): string | null | undefined;
export declare function isSupportedTunnelMode(mode: string): boolean;
export declare function normalizeTunnelStartRequest(input: TunnelStartInput): {
    provider: string;
    mode: string;
    intent: string | undefined;
    configPath: string | null | undefined;
    token: string;
    hostname: string;
    httpsPort: number | undefined;
};
export type TunnelStartRequest = ReturnType<typeof normalizeTunnelStartRequest>;
export declare function validateTunnelStartRequest(request: TunnelStartRequest, capabilities: TunnelCapabilities): void;

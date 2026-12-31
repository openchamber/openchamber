export interface OAuthFlowIdentity {
    flowId?: string;
    provider?: string;
    instance?: string;
}
export interface OAuthFlowRegistration {
    provider: string;
    instance: string;
    deviceCode: string;
    clientId: string;
    expiresIn?: number;
}
interface OAuthFlowRegistryOptions {
    now?: () => number;
    maxEntries?: number;
    maxTtlMs?: number;
    defaultTtlMs?: number;
}
export declare function createOAuthFlowRegistry({ now, maxEntries, maxTtlMs, defaultTtlMs, }?: OAuthFlowRegistryOptions): {
    register: ({ provider, instance, deviceCode, clientId, expiresIn }: OAuthFlowRegistration) => {
        flowId: string;
        expiresAt: number;
    };
    acquire: (identity?: OAuthFlowIdentity) => {
        deviceCode: string;
        clientId: string;
        expiresAt: number;
    };
    release: (flowId: string) => boolean;
    consume: (flowId: string) => boolean;
};
export {};

declare const isSessionText: (value: unknown) => value is string;
export declare function isPublicSessionOrigin(value: string | null | undefined): boolean;
export declare function readSessionOrigin(value: Parameters<typeof isSessionText>[0]): string;
export declare function buildSessionOpenUrl(sessionId: string | null | undefined, sessionOrigin: string | null | undefined): string;
export declare function buildSessionStatusComment({ kind, sessionUrl }: {
    kind: string;
    sessionUrl?: string | null;
}): string;
export type PublicSessionOriginResolver = () => string | null | undefined | Promise<string | null | undefined>;
export type ActiveTunnelReader = () => {
    url: string | null;
    provider: string | null;
    mode: string | null;
} | null;
export declare function resolveEffectiveSessionOrigin(clientOrigin: string, resolveServerPublicOrigin?: PublicSessionOriginResolver, getActiveTunnel?: ActiveTunnelReader): Promise<string>;
export declare function createServerPublicOriginResolver({ env, getActiveTunnel, readSettings, }: {
    env?: NodeJS.ProcessEnv | undefined;
    getActiveTunnel?: ActiveTunnelReader | undefined;
    readSettings?: (() => Promise<{
        publicOrigin?: unknown;
    } | null | undefined>) | undefined;
}): PublicSessionOriginResolver;
export {};

export declare const parseIntegrationConnections: (body: string) => {
    [x: string]: unknown;
    id: string;
    connections: Record<string, unknown>[];
}[];
export declare const parsePluginList: (body: string) => unknown[];
export declare const sessionCookieOf: (headers: Record<string, string[]>) => string;

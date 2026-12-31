interface OpenCodeRequestDependencies {
    buildOpenCodeUrl: (route: string, query: string) => string | URL;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    fetchImpl: typeof fetch;
    timeoutMs: number;
}
interface OpenCodeRequestOptions {
    method?: string;
    body?: object;
    query?: Record<string, string>;
}
export declare const createOpenCodeRequest: ({ buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl, timeoutMs }: OpenCodeRequestDependencies) => (route: string, { method, body, query }?: OpenCodeRequestOptions) => Promise<import("../shared/json-values.js").JsonValue | undefined>;
export {};

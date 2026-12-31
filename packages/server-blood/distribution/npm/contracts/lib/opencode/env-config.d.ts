export interface OpenCodeEnvironmentFields {
    OPENCODE_PORT?: unknown;
    OPENCHAMBER_OPENCODE_PORT?: unknown;
    OPENCHAMBER_INTERNAL_PORT?: unknown;
    OPENCODE_HOST?: unknown;
    OPENCHAMBER_OPENCODE_HOSTNAME?: unknown;
    OPENCHAMBER_PROXY_TIMEOUT_MS?: unknown;
}
export interface OpenCodeEnvConfigOptions {
    env?: unknown;
    logger?: Pick<Console, 'warn' | 'error'> | null;
}
export declare const isValidOpenCodeHostname: (value: unknown) => value is string;
export declare const resolveProxyRequestTimeoutMs: (env?: Pick<OpenCodeEnvironmentFields, 'OPENCHAMBER_PROXY_TIMEOUT_MS'>, logger?: Pick<Console, 'warn'> | null) => number;
export declare const resolveOpenCodeEnvConfig: (options?: OpenCodeEnvConfigOptions) => {
    configuredOpenCodePort: number | null;
    configuredOpenCodeHost: {
        origin: string;
        port: number;
    } | null;
    effectivePort: number | null;
    configuredOpenCodeHostname: string;
};

export interface GlabFailure {
    code?: unknown;
    killed?: unknown;
    stdout?: unknown;
    stderr?: unknown;
}
export interface GlabProcessOutput {
    stdout?: unknown;
    stderr?: unknown;
}
type GlabCommandOutput = (string | GlabProcessOutput) & {
    failed?: GlabFailure | null | undefined;
};
export interface GlabLookupOptions {
    execFile?: ((file: string, args: string[], options: {
        encoding: 'utf8';
        timeout: number;
        windowsHide: true;
    }) => Promise<GlabCommandOutput>) | undefined;
    timeoutMs?: number | undefined;
}
export type GlabTokenResult = {
    token: string;
    unknown?: never;
    gone?: never;
    reason?: never;
} | {
    token?: never;
    unknown: true;
    gone?: never;
    reason: 'missing' | 'timeout' | 'unknown' | 'unrecognized';
} | {
    token?: never;
    unknown?: never;
    gone: true;
    reason?: never;
};
export declare function getGlabTokenResult(origin: string, options?: GlabLookupOptions): Promise<GlabTokenResult>;
export declare function getGlabToken(origin: string, options?: GlabLookupOptions): Promise<string | null>;
export {};

export interface DevServerPage {
    title: string | null;
    icon: string | null;
}
export type DevServerPageProbe = DevServerPage | null;
export interface DevServerPageTarget {
    port: number;
    pid: number | null;
}
export interface DevServerPageProber {
    describe: (targets: DevServerPageTarget[]) => Promise<Map<number, DevServerPageProbe>>;
}
export interface DevServerPageProberOptions {
    fetch?: typeof globalThis.fetch;
    now?: () => number;
    firstAnswersDeadline?: () => Promise<void>;
    timeoutMs?: number;
    ttlMs?: number;
    concurrency?: number;
}
export declare const extractPageTitle: (html: string) => string | null;
export declare const extractIconHref: (html: string) => string | null;
export declare const probeDevServerPage: (fetchImpl: typeof globalThis.fetch, port: number, timeoutMs: number) => Promise<DevServerPageProbe>;
export declare const createDevServerPageProber: ({ fetch: fetchImpl, now, firstAnswersDeadline, timeoutMs, ttlMs, concurrency, }?: DevServerPageProberOptions) => DevServerPageProber;

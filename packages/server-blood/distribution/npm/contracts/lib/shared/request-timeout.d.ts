export declare const fetchWithRequestTimeout: (fetchImpl: typeof fetch, input: Parameters<typeof fetch>[0], init: RequestInit, timeoutMs: number | undefined) => Promise<Response>;
export declare const withoutBodyTimeout: <Init extends RequestInit>(init: Init) => Init;

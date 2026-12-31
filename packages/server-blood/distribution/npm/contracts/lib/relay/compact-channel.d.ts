export declare const TUNNEL_REUSE_HEADER = "x-openchamber-tunnel-reuse";
export declare const JSON_CONTENT_TYPE: RegExp;
export declare const EVENT_STREAM_CONTENT_TYPE: RegExp;
export declare const EVENT_WS_PATH: RegExp;
export declare const BROWSER_ONLY_RESPONSE_HEADERS: Set<string>;
export declare const createRequestHeadReader: () => {
    read(payload: Uint8Array): {
        method: string;
        path: string;
        query: string;
        hasBody?: unknown;
        headers: {};
    };
};
export declare const readReusableBody: (response: Response) => Promise<{
    body: Buffer<ArrayBuffer>;
    rest: null;
} | {
    body: Buffer<ArrayBuffer>;
    rest: ReadableStreamDefaultReader<Uint8Array<ArrayBuffer>>;
} | null>;
export declare function wholeBody(read: NonNullable<Awaited<ReturnType<typeof readReusableBody>>>): AsyncGenerator<Buffer<ArrayBuffer> | Uint8Array<ArrayBuffer>, void, unknown>;
export declare const deflatedWaitMs: (plain: Uint8Array) => 0 | 250;
export declare function deflateStream(body: ReadableStream<Uint8Array<ArrayBuffer>>, signal: AbortSignal, onWait: (waitMs: number) => void): AsyncGenerator<Uint8Array<ArrayBuffer>, void, unknown>;

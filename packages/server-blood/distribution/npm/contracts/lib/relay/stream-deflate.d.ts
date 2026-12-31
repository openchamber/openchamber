export declare const DEFLATED_STREAM_ENCODING = "deflate-stream";
export declare const createStreamDeflater: () => {
    flush: (bytes: Uint8Array) => Promise<Uint8Array<ArrayBuffer>>;
    close(): void;
};

import type { IncomingHttpHeaders } from 'node:http';
type UploadRequest = AsyncIterable<Buffer | Uint8Array | string> & {
    headers?: IncomingHttpHeaders;
    resume?: () => void;
};
export type UploadResult = {
    ok: true;
    buffer: Buffer<ArrayBuffer>;
} | {
    ok: false;
    status: number;
    error: string;
};
export declare const guestUploadMaxBytes: () => number;
export declare const readGuestUploadBody: (req: UploadRequest, maxBytes: number) => Promise<UploadResult>;
export {};

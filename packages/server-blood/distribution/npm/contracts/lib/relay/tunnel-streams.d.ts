import { createFragmentAssembler } from './tunnel-codec.js';
export declare const isText: (value: unknown) => value is string;
export declare const toError: <Failure>(value: Failure) => Error;
export declare const abortError: () => DOMException;
export interface RelayTunnelSocket {
    readonly readyState: number;
    readonly protocol: string;
    readonly bufferedAmount: number;
    onopen: (() => void) | null;
    onmessage: ((event: {
        data: string | ArrayBuffer;
    }) => void) | null;
    onerror: (() => void) | null;
    onclose: ((event: {
        code: number;
        reason: string;
    }) => void) | null;
    send(data: string | ArrayBuffer | ArrayBufferView): void;
    close(code?: number, reason?: string): void;
    abort(reason?: string): void;
}
export type TunnelBody = string | Uint8Array | ArrayBuffer | ReadableStream<Uint8Array> | AsyncIterable<Uint8Array>;
export interface TunnelFetchInit {
    method?: string;
    headers?: HeadersInit;
    body?: TunnelBody | null;
    signal?: AbortSignal | null;
}
export type StreamHandler = {
    handleFrame(frameType: number, payload: Uint8Array<ArrayBuffer>): void;
    fail(error: Error): void;
};
export type ActiveChannel = {
    streams: Map<number, StreamHandler>;
    assembler: ReturnType<typeof createFragmentAssembler>;
    nextStreamId(): number;
    send(frame: Uint8Array<ArrayBuffer>): void;
    pendingBytes?: () => number;
    abortStream?: (streamId: number, frame: Uint8Array<ArrayBuffer>) => void;
    dead: boolean;
};
export type WaitForChannel = (signal?: AbortSignal | null) => Promise<ActiveChannel>;
export declare const MAX_UNREAD_BODY_BYTES: number;
export declare const createTunnelFetch: (waitForChannel: WaitForChannel, maxUnreadBytes?: number) => (input: string | URL, init?: TunnelFetchInit) => Promise<Response>;
export declare const createTunnelSocketOpener: (waitForChannel: WaitForChannel) => (pathWithQuery: string, protocols?: string[]) => RelayTunnelSocket;

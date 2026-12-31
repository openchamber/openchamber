export declare const MAX_TUNNEL_PAYLOAD_BYTES: number;
export declare const TunnelFrameType: {
    HttpRequest: number;
    HttpBody: number;
    HttpResponse: number;
    StreamEnd: number;
    StreamAbort: number;
    WsOpen: number;
    WsOpened: number;
    WsText: number;
    WsBinary: number;
    WsClose: number;
    Ping: number;
    Pong: number;
    DeliveryAck: number;
    KnownChunks: number;
};
export interface TunnelFrame {
    frameType: number;
    streamId: number;
    payload: Uint8Array<ArrayBuffer>;
    hasMoreFragments: boolean;
}
export declare const decodeDeliveryAck: (payload: Uint8Array) => number;
export declare const encodeDeliveryAck: (receivedBytes: number) => Uint8Array<ArrayBuffer>;
export declare const createStreamIdAllocator: () => {
    next(): number;
};
export declare class TunnelCodecError extends Error {
    constructor(message: string);
}
export declare const encodeTunnelFrame: (frameType: number, streamId: number, payload: Uint8Array, hasMoreFragments?: boolean) => Uint8Array<ArrayBuffer>;
export declare const frameTypeOf: (frame: Uint8Array) => number;
export declare const frameStreamId: (frame: Uint8Array) => number;
export declare const decodeTunnelFrame: (frame: Uint8Array) => TunnelFrame;
export declare const encodeJsonPayload: <T>(value: T) => Uint8Array<ArrayBuffer>;
export declare const decodeJsonPayload: <T>(payload: Uint8Array, validate: (parsed: unknown) => parsed is T) => T;
export declare const chunkPayload: (bytes: Uint8Array, chunkSize?: number) => Uint8Array<ArrayBuffer>[];
export declare const encodeFragmentedMessage: (frameType: number, streamId: number, payload: Uint8Array) => Uint8Array<ArrayBuffer>[];
export declare const createFragmentAssembler: (maxMessageBytes?: number) => {
    push(frame: TunnelFrame): Uint8Array<ArrayBuffer> | null;
    dropStream(streamId: number): void;
};
export declare const encodeFrameBatch: (frames: Uint8Array[]) => Uint8Array<ArrayBuffer>;
export declare const decodeFrameBatch: (plaintext: Uint8Array) => Uint8Array<ArrayBuffer>[];
export declare const DEFAULT_BATCH_WINDOW_MS = 150;
export interface OutboundFrameBatcherOptions {
    windowMs?: number;
    defer?: (flush: () => void) => void;
    sendBatch: (frames: Uint8Array<ArrayBuffer>[]) => void;
    now?: () => number;
}
export declare const createOutboundFrameBatcher: (options: OutboundFrameBatcherOptions) => {
    enqueue: (frame: Uint8Array<ArrayBuffer>) => void;
    dropStream: (streamId: number) => void;
    dispose(): void;
};

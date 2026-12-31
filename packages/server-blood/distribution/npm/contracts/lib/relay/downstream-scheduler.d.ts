export declare const DOWNSTREAM_CHUNK_BYTES: number;
export declare const NEXT_FRAME_WAIT_MS = 2;
export declare const HEARTBEAT_WAIT_MS = 250;
interface DownstreamSchedulerOptions<BufferType extends ArrayBufferLike> {
    sendBatch: (frames: Uint8Array<BufferType>[]) => Promise<void>;
    onError: (cause: unknown) => void;
    maxBatchFrames?: number;
    now?: () => number;
}
export declare const createDownstreamScheduler: <BufferType extends ArrayBufferLike = ArrayBufferLike>({ sendBatch, onError, maxBatchFrames, now }: DownstreamSchedulerOptions<BufferType>) => {
    send(frame: Uint8Array<BufferType>, waitMs?: number): Promise<void>;
    acknowledge(bytes: number): void;
    cancel(streamId: number): void;
    close: () => void;
};
export {};

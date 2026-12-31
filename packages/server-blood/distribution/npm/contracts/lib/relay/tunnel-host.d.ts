export interface TunnelHostDependencies {
    connectionId: string;
    getLocalPort: () => number | undefined;
    sendFrame: (plaintextFrame: Uint8Array<ArrayBuffer>, waitMs: number) => void | Promise<void>;
    getBufferedAmount: () => number;
    bodyDeliveryTimeoutMs?: number;
    responseChunkBytes?: number | undefined;
    cancelPendingFrames?: (streamId: number) => void;
    compact?: boolean;
}
export declare const isAllowedRelayWebSocketPath: (pathname: string) => boolean;
export declare const createTunnelHost: ({ connectionId, getLocalPort, sendFrame, getBufferedAmount, bodyDeliveryTimeoutMs, responseChunkBytes, cancelPendingFrames, compact }: TunnelHostDependencies) => {
    handleFrame: (plaintextFrame: Uint8Array) => Promise<void>;
    close: () => void;
    readonly streamCount: number;
};

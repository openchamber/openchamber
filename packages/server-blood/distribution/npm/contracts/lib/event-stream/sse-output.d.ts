import type { OutgoingHttpHeaders } from 'node:http';
export declare const createSseBoundaryTracker: () => {
    observe(value: string | Uint8Array): boolean;
    isAtBoundary(): boolean;
};
export declare const takeDeltaHold: (headers: OutgoingHttpHeaders) => boolean;
export declare const createSseOutput: (write: (value: string | Uint8Array) => Promise<boolean>, holdsDeltas: boolean) => {
    isAtBoundary: () => boolean;
    push(value: Uint8Array): Promise<boolean>;
    pushBlock(block: string): Promise<boolean>;
    end(): Promise<boolean>;
};

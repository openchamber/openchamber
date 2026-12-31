export interface RingEntry {
    eventId: string;
    serializedFrame: string;
    bytes: number;
    sequence: number;
}
export declare function createReplayRing<T extends RingEntry>(limit: number, byteLimit: number, evicted: (entry: T) => void): {
    push(entry: T): void;
    entries(): T[];
    clear(): void;
};

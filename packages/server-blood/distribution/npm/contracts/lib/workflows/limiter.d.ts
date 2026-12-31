export declare const createLimiter: (limit: number) => {
    acquire: (signal: AbortSignal, nodeId?: string | null) => Promise<() => void>;
};

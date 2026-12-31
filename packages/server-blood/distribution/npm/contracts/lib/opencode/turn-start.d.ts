export interface TurnStartReaderOptions {
    buildOpenCodeUrl: (path: string, prefix: string) => string;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
}
export declare const createTurnStartReader: ({ buildOpenCodeUrl, getOpenCodeAuthHeaders, timeoutMs, fetchImpl, }: TurnStartReaderOptions) => {
    readTurnStart: (sessionId: string) => Promise<number | null>;
};

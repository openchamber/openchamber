interface TickTimersOptions {
    quietMs: number;
    canRun: (sessionId: string) => boolean;
    run: (sessionId: string) => Promise<void>;
}
export declare const createTickTimers: ({ quietMs, canRun, run }: TickTimersOptions) => {
    arm: (sessionId: string, delayMs?: number) => void;
    poll: (sessionId: string, delayMs: number) => void;
    clear: (sessionId: string) => void;
    has: (sessionId: string) => boolean;
    hasEvent: (sessionId: string) => boolean;
    stop: () => void;
};
export {};

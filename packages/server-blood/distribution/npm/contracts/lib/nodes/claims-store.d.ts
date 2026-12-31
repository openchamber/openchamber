export type SessionClaims = Array<[sessionId: string, nodeId: string]>;
export interface ClaimsStore {
    load(): Promise<SessionClaims>;
    save(claims: SessionClaims): void;
    saveNow(claims: SessionClaims): Promise<void>;
    flush(): Promise<void>;
}
export declare function createClaimsStore({ directory, debounceMs, logger, setTimer, clearTimer }: {
    directory: string;
    debounceMs?: number;
    logger?: {
        warn?: (message: string) => void;
    };
    setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
    clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
}): ClaimsStore;

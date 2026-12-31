export declare function createSerialRefresh<Request, Result>({ maxConcurrent }?: {
    maxConcurrent?: number | undefined;
}): {
    run(key: string, request: Request, execute: (requests: Request[]) => Promise<Result>): Promise<Result>;
};

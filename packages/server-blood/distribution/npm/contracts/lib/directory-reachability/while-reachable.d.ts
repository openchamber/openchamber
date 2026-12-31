export declare const whileReachable: <Result>(directory: string, task: () => Promise<Result>, { checkDirectory, recheckMs }?: {
    checkDirectory?: ((directory: string) => Promise<import("./index.js").Reachability>) | undefined;
    recheckMs?: number | undefined;
}) => Promise<Result>;

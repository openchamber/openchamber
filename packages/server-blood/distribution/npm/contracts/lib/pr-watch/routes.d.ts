import type { PrWatchStopResult, PublicPrWatchSnapshot, createPrWatchRuntime } from './runtime.js';
type PrWatchRuntime = ReturnType<typeof createPrWatchRuntime>;
type PrWatchRouteBody = PublicPrWatchSnapshot | PrWatchStopResult | {
    error: unknown;
};
export interface PrWatchRouteResponse {
    status: (status: number) => PrWatchRouteResponse;
    json: (body: PrWatchRouteBody) => void;
}
export interface PrWatchRouteApp {
    get: (route: string, handler: (req: {
        params: {
            sessionID?: string;
        };
        query: {
            url?: unknown;
        };
    }, res: PrWatchRouteResponse) => Promise<void>) => void;
    delete: PrWatchRouteApp['get'];
}
export declare function registerPrWatchRoutes(app: PrWatchRouteApp, runtime: PrWatchRuntime): void;
export {};

import type { createUsageHistoryRuntime } from './runtime.js';
import type { Response } from '../shared/http-contracts.js';
type UsageHistoryRuntime = Pick<ReturnType<typeof createUsageHistoryRuntime>, 'read' | 'status' | 'syncIfStale'>;
type RouteResponse = Response<unknown>;
interface UsageHistoryApp {
    get: (path: string, handler: (req: {
        query: unknown;
    }, res: RouteResponse) => Promise<RouteResponse> | RouteResponse) => void;
    post: (path: string, handler: (req: {
        query: unknown;
    }, res: RouteResponse) => Promise<RouteResponse>) => void;
}
export declare const registerUsageHistoryRoutes: (app: UsageHistoryApp, { usageHistoryRuntime }: {
    usageHistoryRuntime: UsageHistoryRuntime;
}) => void;
export {};

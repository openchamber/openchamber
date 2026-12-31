import type { createSessionWarmingRuntime } from './runtime.js';
import type { SessionWarmingSnapshot } from './contracts.js';
import type { Response } from '../shared/http-contracts.js';
interface SessionWarmingRouteOptions {
    sessionWarmingRuntime: ReturnType<typeof createSessionWarmingRuntime>;
    setGlobalWarming: (enabled: boolean) => void;
    setGlobalWarmingDuration: (minutes: number) => void;
}
type RouteResponse = Response<SessionWarmingSnapshot | {
    error: unknown;
}>;
type RouteHandler = (req: {
    body: unknown;
    params: Record<string, string | undefined>;
}, res: RouteResponse) => RouteResponse;
interface SessionWarmingApp {
    get: (path: string, handler: RouteHandler) => void;
    put: (path: string, handler: RouteHandler) => void;
}
export declare const registerSessionWarmingRoutes: (app: SessionWarmingApp, { sessionWarmingRuntime, setGlobalWarming, setGlobalWarmingDuration }: SessionWarmingRouteOptions) => void;
export {};

import type { createSessionTodosRuntime } from './runtime.js';
import type { Response } from '../shared/http-contracts.js';
type SessionTodosRuntime = ReturnType<typeof createSessionTodosRuntime>;
type SessionTodosResponse = Awaited<ReturnType<SessionTodosRuntime['read']>> | {
    error: string;
};
type RouteResponse = Response<SessionTodosResponse>;
interface SessionTodosApp {
    get: (path: string, handler: (req: {
        params: {
            sessionId?: unknown;
        };
        query: unknown;
    }, res: RouteResponse) => Promise<RouteResponse>) => void;
}
export declare const registerSessionTodosRoutes: (app: SessionTodosApp, { sessionTodosRuntime }: {
    sessionTodosRuntime: SessionTodosRuntime;
}) => void;
export {};

import type { Application } from '../shared/http-contracts.js';
import type { createRoutingRuntime } from './runtime.js';
type RoutingRuntime = ReturnType<typeof createRoutingRuntime>;
export declare function registerRoutingRoutes(app: Application, runtime: RoutingRuntime, machine?: boolean): void;
export declare function registerRoutingPromptRewrite(app: Application, runtime: RoutingRuntime): void;
export {};

import type { Application } from '../shared/http-contracts.js';
import type { createExtensionWaitsRuntime } from './runtime.js';
export declare function registerExtensionWaitsRoutes(app: Application, runtime: ReturnType<typeof createExtensionWaitsRuntime>): void;

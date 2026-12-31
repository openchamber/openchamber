import type { Application } from '../shared/http-contracts.js';
import { type createMessageQueueRuntime } from './runtime.js';
export declare function registerMessageQueueRoutes(app: Application, runtime: ReturnType<typeof createMessageQueueRuntime>): void;

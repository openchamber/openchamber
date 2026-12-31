import type { Application } from '../shared/http-contracts.js';
import type { AgentMemoryRuntime } from './runtime.js';
interface AgentMemoryRouteDependencies {
    agentMemoryRuntime: AgentMemoryRuntime;
    isAgentMemoryEnabled?: () => boolean | Promise<boolean>;
}
export declare const registerAgentMemoryRoutes: (app: Application, dependencies: AgentMemoryRouteDependencies) => void;
export {};

import type { Application } from '../shared/http-contracts.js';
import type { createProjectContextRuntime } from './runtime.js';
export interface ProjectContextRouteDependencies {
    projectContextRuntime: ReturnType<typeof createProjectContextRuntime>;
}
export declare const registerProjectContextRoutes: (app: Application, dependencies: ProjectContextRouteDependencies) => void;

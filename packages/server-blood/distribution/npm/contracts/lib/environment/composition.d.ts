import { createEnvironmentRuntime } from './runtime.js';
import { createStorePowerShellFallback } from './store-powershell.js';
import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
export declare const composeEnvironmentRuntime: (options: Parameters<typeof createEnvironmentRuntime>[0], powerShellOptions: Parameters<typeof createStorePowerShellFallback>[0]) => {
    forDirectory: (directory: string, { refresh }?: {
        refresh?: boolean;
    }) => Promise<{
        [x: string]: string;
    } | null>;
    applyToDirectory: (directory: string, env: import("./variables.js").ProcessEnvironment, options?: {
        refresh?: boolean;
    }) => Promise<import("./variables.js").ProcessEnvironment>;
    forAgentShell: (directory: string) => Promise<{
        [x: string]: string;
    } | null>;
    forOpenCode: () => {
        [x: string]: string;
    };
    forClaudeQuota: () => {
        CLAUDE_CONFIG_DIR: string | undefined;
    };
    projectIdFor: (directory: string) => Promise<string | null>;
    projectStatus: (projectId: string) => import("./runtime.js").ProjectEnvironmentStatus | null;
    invalidateProject: (changedProjectId: string) => void;
    reloadProject: (projectId: string, projectPath: string) => Promise<import("./runtime.js").ProjectEnvironmentStatus | null>;
    registerRoutes: (app: Application, express: Pick<ExpressFactory, 'json'>, authorizeRequest: (req: Pick<Request, 'socket' | 'headers'>) => boolean) => void;
};

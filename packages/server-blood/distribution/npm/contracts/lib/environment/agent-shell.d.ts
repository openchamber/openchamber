import { z } from 'zod';
import type { EnvironmentRuntime } from './runtime.js';
import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
export declare const AGENT_SHELL_PLUGIN_HELPERS: string;
export declare const createAgentShellSetupCode: ({ callbackExpr, storePowerShell }: {
    callbackExpr: string;
    storePowerShell?: boolean;
}) => string;
export declare const materializeAgentShellPlugin: ({ fsPromises, path: pathModule, instanceDir }: {
    fsPromises: Pick<typeof import('node:fs/promises'), 'mkdir' | 'writeFile'>;
    path: Pick<typeof import('node:path'), 'join'>;
    instanceDir: string;
}) => Promise<string>;
export declare const agentShellRequestSchema: z.ZodObject<{
    directory: z.ZodString;
    base: z.ZodOptional<z.ZodString>;
    env: z.ZodRecord<z.ZodString, z.ZodOptional<z.ZodString>>;
    shell: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
type AgentShellRequest = z.infer<typeof agentShellRequestSchema>;
export declare const agentShellChanges: (runtime: Pick<EnvironmentRuntime, 'forAgentShell'>, request: AgentShellRequest) => Promise<{
    [k: string]: string;
}>;
export declare const registerAgentShellEnvironmentRoute: (app: Application, express: Pick<ExpressFactory, 'json'>, { authorizeRequest, runtime, storePowerShell }: {
    authorizeRequest: (req: Pick<Request, 'socket' | 'headers'>) => boolean;
    runtime: Pick<EnvironmentRuntime, 'forAgentShell'>;
    storePowerShell: (request: AgentShellRequest) => Promise<string | undefined>;
}) => void;
export {};

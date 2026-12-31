import type { ProjectActionsDependencies } from '../openchamber-control/project-actions.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
import type { ControlOptions, createOpenChamberControlService } from '../openchamber-control/service.js';
import { type AgentToolPayload } from './call-context.js';
export type { AgentToolPayload } from './call-context.js';
import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
export interface AgentToolInput extends ControlInput {
    action?: unknown;
    overwrite?: unknown;
    script?: unknown;
    runId?: unknown;
    answer?: unknown;
    scope?: unknown;
    memoryId?: unknown;
    type?: unknown;
}
export interface PluginOptions {
    includeControl?: boolean;
    includeSchedule?: boolean;
    includeWeb?: boolean;
    includeMemory?: boolean;
    includeKnowledge?: boolean;
    includeNotify?: boolean;
    includeRender?: boolean;
    includeShare?: boolean;
    includeImage?: boolean;
    includeSecret?: boolean;
    includeUsage?: boolean;
    includeTerminal?: boolean;
    includeActions?: boolean;
    includeWorkflow?: boolean;
}
export interface AgentToolDependencies {
    crypto: Pick<typeof import('node:crypto'), 'randomBytes' | 'timingSafeEqual'>;
    fsPromises: Pick<typeof import('node:fs/promises'), 'mkdir' | 'writeFile'>;
    path: Pick<typeof import('node:path'), 'join'>;
    instanceDir: string;
    env?: NodeJS.ProcessEnv;
    getActivePort: () => number | null;
    getActiveHost?: () => string | null | undefined;
    executeAction?: ReturnType<typeof createOpenChamberControlService>['execute'];
    assertWorkerAction?: ReturnType<typeof createOpenChamberControlService>['assertWorkerAction'];
    resolveSessionDirectory?: ReturnType<typeof createOpenChamberControlService>['resolveSessionDirectory'];
    releaseAnswerWaits?: ReturnType<typeof createOpenChamberControlService>['releaseAnswerWaits'];
    keepAliveMs?: number;
    projectActions?: Omit<ProjectActionsDependencies, 'readCheckout' | 'platform'> | null;
}
export interface ResultFields {
    ok: boolean;
    action: AgentToolInput['action'];
    data?: Awaited<ReturnType<NonNullable<AgentToolDependencies['executeAction']>>> | {
        partial: true;
        partialAction: unknown;
        sessionId: unknown;
        directory: unknown;
    };
    error?: {
        message: string;
        kind: 'usage' | 'runtime';
        code?: string;
    };
    note?: string;
}
export { managedPermissionRules } from './gated-tools.js';
export declare const OPENCODE_TOOLS_REPLACED_BY_CONTROL: string[];
export declare const buildAgentToolEntries: ({ includeControl, includeSchedule, includeWeb, includeMemory, includeKnowledge, includeNotify, includeRender, includeShare, includeImage, includeSecret, includeUsage, includeTerminal, includeActions, includeWorkflow }: Required<PluginOptions>) => {
    control: string;
    schedule: string;
    web: string;
    memory: string;
    knowledge: string;
    notify: string;
    render: string;
    secret: string;
    image: string;
    usage: string;
    terminal: string;
    actions: string;
    workflow: string;
};
export declare const AGENT_TOOL_DYNAMIC_HELPERS: string;
export declare const createAgentToolRuntime: (dependencies: AgentToolDependencies) => {
    pluginDirectory: string;
    materializePlugin: ({ includeControl, includeSchedule, includeWeb, includeMemory, includeKnowledge, includeNotify, includeRender, includeShare, includeImage, includeSecret, includeUsage, includeTerminal, includeActions, includeWorkflow }?: PluginOptions, targetDir?: string) => Promise<string>;
    useChildToken: (token: string) => void;
    createChildEnv: () => {
        OPENCHAMBER_AGENT_TOOL_URL: string;
        OPENCHAMBER_AGENT_TOOL_TOKEN: string;
    };
    ensureBridgeCredentials: () => {
        url: string;
        token: string;
    } | null;
    authorizeRequest: (req: Pick<Request, 'socket' | 'headers'>) => boolean;
    registerRoutes: (app: Application, express: Pick<ExpressFactory, 'json'>) => void;
    execute: (payload?: AgentToolPayload, options?: ControlOptions) => Promise<ResultFields & {
        schemaVersion: number;
    }>;
    abortSession: (sessionID: AgentToolPayload['sessionID']) => number;
    processSessionEvent: ({ type, properties }: {
        type: string;
        properties: object;
    }) => void;
    hasProjectActions: (directory: string) => Promise<boolean>;
};

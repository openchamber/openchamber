import type { ModelInfo, OpenCodeClient } from '@opencode/client';
import type { ScheduledTask } from '../projects/contracts.js';
export interface SessionDefaultSettings {
    defaultModel?: unknown;
    defaultVariant?: unknown;
    defaultAgent?: unknown;
}
export declare const readModelCatalog: (client: Pick<OpenCodeClient, 'model'>) => Promise<ModelInfo[] | null>;
export declare const assertAgentAvailable: (client: Pick<OpenCodeClient, 'agent' | 'plugin'>, agent: string | null | undefined) => Promise<void>;
export declare const resolveRunSelection: (execution: ScheduledTask['execution'], client: Pick<OpenCodeClient, 'model'>, readDefaults: ((catalog: Awaited<ReturnType<typeof readModelCatalog>>) => Promise<ReturnType<typeof resolveSessionDefaults> | null>) | null, logger: Pick<Console, 'warn'>) => Promise<{
    providerID: string | null;
    modelID: string | null;
    variant: string | null;
    agent: string | null;
}>;
export declare const resolveSessionDefaults: ({ settings, project, catalog }: {
    settings?: SessionDefaultSettings | null;
    project?: SessionDefaultSettings | null;
    catalog?: readonly ModelInfo[] | null;
}) => {
    providerID: string | null;
    modelID: string | null;
    variant: string | null;
    agent: string | null;
};
interface ScopeDefaultSettings extends SessionDefaultSettings {
    chatsDefaultAgent?: unknown;
    chatsDefaultModel?: unknown;
    chatsDefaultVariant?: unknown;
    projects?: unknown;
}
export declare const createReadSessionDefaults: ({ readSettings, sanitizeProjects, chatsScopeID }: {
    readSettings: () => Promise<ScopeDefaultSettings | null | undefined>;
    sanitizeProjects: (projects: ScopeDefaultSettings['projects']) => ReadonlyArray<SessionDefaultSettings & {
        id: string;
    }> | undefined;
    chatsScopeID: string;
}) => (projectID: string, catalog?: readonly ModelInfo[] | null) => Promise<{
    providerID: string | null;
    modelID: string | null;
    variant: string | null;
    agent: string | null;
}>;
export {};

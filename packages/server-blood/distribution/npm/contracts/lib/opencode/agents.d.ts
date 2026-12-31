import type { AgentEntity } from './config-v2.js';
import type { AgentMode } from './config-v2-contracts.js';
import { type AgentWriteGuard } from './agent-override.js';
import type { JsonValue } from '../shared/json-values.js';
export type AgentScope = 'user' | 'project';
export interface AgentLookupCache {
    userAgentIndexByName: Map<string, string>;
    userAgentIndexReady: boolean;
}
export type AgentConfig = {
    revision: string;
    builtInMode: AgentMode | undefined;
} & ({
    source: 'md';
    scope: AgentScope;
    path: string;
    legacy: boolean;
    config: AgentEntity;
} | {
    source: 'json';
    scope: AgentScope;
    path: string | null;
    legacy: boolean;
    config: AgentEntity;
} | {
    source: 'none';
    scope: null;
    path: null;
    legacy: false;
    config: AgentEntity;
});
export interface DisabledAgent {
    name: string;
    scope: AgentScope | null;
    path: string | null;
    description?: string;
}
declare function getAgentSources(agentName: string, workingDirectory: string | null, lookupCache?: AgentLookupCache): {
    md: {
        exists: boolean;
        path: string | null;
        scope: "project" | "user" | null;
        legacy: boolean;
        fields: string[];
    };
    json: {
        exists: boolean;
        path: string;
        scope: "project" | "user" | null;
        sectionKey: string | null;
        legacy: boolean;
        fields: string[];
    };
    projectMd: {
        exists: boolean;
        path: string | null;
    };
    userMd: {
        exists: boolean;
        path: string;
    };
};
declare function getAgentConfig(agentName: string, workingDirectory: string | null, lookupCache?: AgentLookupCache): AgentConfig;
declare function getAgentPermissions(agentName: string, workingDirectory: string | null, lookupCache?: AgentLookupCache): {
    global: import("./config-v2-contracts.js").PermissionRule[];
    agent: import("./config-v2-contracts.js").PermissionRule[];
    effective: import("./config-v2-contracts.js").EffectivePermissionRule[];
    source: "json" | "md" | "none";
    path: string | null;
    revision: string;
};
declare function createAgent(agentName: string, config: JsonValue, workingDirectory: string | null, scope?: AgentScope): {
    scope: "project" | "user";
    path: string;
};
declare function updateAgent(agentName: string, updates: JsonValue, workingDirectory: string | null, guard?: AgentWriteGuard): {
    readonly source: 'none';
    readonly scope: null;
    readonly path: null;
    readonly revision: "none";
} | {
    readonly success: false;
    readonly conflict: true;
    readonly path: null;
    readonly error: 'The agent configuration changed on disk';
} | {
    revision: string | null;
    source: string;
    scope: AgentScope;
    path: string;
};
declare function deleteAgent(agentName: string, workingDirectory: string | null, scope?: AgentScope): void;
declare function listDisabledAgents(workingDirectory: string | null): DisabledAgent[];
export { listDisabledAgents, getAgentSources, getAgentConfig, getAgentPermissions, createAgent, updateAgent, deleteAgent, };

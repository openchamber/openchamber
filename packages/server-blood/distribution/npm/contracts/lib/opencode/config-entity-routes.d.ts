import type { Application } from '../shared/http-contracts.js';
import type { JsonValue } from '../shared/json-values.js';
import type { createProjectDirectoryRuntime } from '../projects/project-directory-runtime.js';
import type * as agents from './agents.js';
import type * as commands from './commands.js';
import type * as mcp from './mcp.js';
export interface ConfigEntityRouteDependencies<Snippet> extends Pick<ReturnType<typeof createProjectDirectoryRuntime>, 'resolveProjectDirectory' | 'resolveOptionalProjectDirectory'>, Pick<typeof agents, 'getAgentSources' | 'getAgentConfig' | 'getAgentPermissions' | 'listDisabledAgents' | 'createAgent' | 'updateAgent' | 'deleteAgent'>, Pick<typeof commands, 'getCommandSources' | 'getCommandConfig' | 'createCommand' | 'updateCommand' | 'deleteCommand'>, Pick<typeof mcp, 'listMcpConfigs' | 'getMcpConfig' | 'createMcpConfig' | 'updateMcpConfig' | 'deleteMcpConfig'> {
    listSnippets: (directory: string | null) => Snippet[];
    getSnippet: (name: string, directory: string | null) => Snippet | null;
    createSnippet: (name: string, config: SnippetBody, directory: string | null, scope: string) => Snippet | null;
    updateSnippet: (name: string, updates: SnippetBody, directory: string | null) => Snippet | null;
    deleteSnippet: (name: string, directory: string | null) => void;
    expandSnippets: (text: string, directory: string | null) => string;
    previewSnippet: (content: string, directory: string | null) => string;
}
interface SnippetBody {
    name?: JsonValue;
    scope?: string;
    content?: string | null;
    aliases?: JsonValue[];
    description?: string;
}
export declare const registerConfigEntityRoutes: <Snippet>(app: Application, dependencies: ConfigEntityRouteDependencies<Snippet>) => void;
export {};

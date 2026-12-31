import { type ManagedPluginEntry } from './managed-plugin-config.js';
import { MANAGED_CONFIG_FILE_NAME } from './instance-dir.js';
import { type TitleModelSettings } from '../small-model/title-model.js';
export { retireClaudePlugin } from './retired-plugins.js';
import type { OpenCodePluginDelivery } from '../guests/opencode-plugin.js';
import type { Application } from '../shared/http-contracts.js';
import type { createAgentToolRuntime } from '../agent-tool/runtime.js';
import type { LimitFailoverConfigurationInput } from '../limit-failover/policy.js';
export interface ManagedConfigSettings extends LimitFailoverConfigurationInput, TitleModelSettings {
    agentControlToolEnabled?: unknown;
    agentScheduleToolEnabled?: unknown;
    agentWebToolEnabled?: unknown;
    agentMemoryToolEnabled?: unknown;
    agentKnowledgeToolEnabled?: unknown;
    agentNotifyToolEnabled?: unknown;
    agentRenderToolEnabled?: unknown;
    agentImageToolEnabled?: unknown;
    agentSecretToolEnabled?: unknown;
    agentUsageToolEnabled?: unknown;
    agentTerminalToolEnabled?: unknown;
    agentActionsToolEnabled?: unknown;
    agentWorkflowToolEnabled?: unknown;
}
export interface ManagedConfigDependencies {
    fsPromises: typeof import('node:fs/promises');
    path: typeof import('node:path');
    instanceDir: string;
    dataDir?: string;
    env?: NodeJS.ProcessEnv;
    agentToolRuntime?: (Pick<ReturnType<typeof createAgentToolRuntime>, 'materializePlugin' | 'createChildEnv'> & Partial<Pick<ReturnType<typeof createAgentToolRuntime>, 'ensureBridgeCredentials'>>) | null;
    limitFailoverRuntime?: {
        materializePlugin: (instanceDir?: string) => Promise<string>;
    } | null;
    readSettings: () => ManagedConfigSettings | null | Promise<ManagedConfigSettings | null>;
    listExtensionSkillDirectories?: () => Promise<string[]>;
    listExtensionPluginDirectories?: () => Promise<string[]>;
    listExtensionPlugins?: () => Promise<ManagedPluginEntry[]>;
    openchamberVersion?: string;
    materializeAuthoringCommands?: (targetDir: string) => Promise<Record<string, {
        description: string;
        template: string;
    }>>;
    readPluginDenials?: () => Array<{
        action: string;
        resource: string;
        effect: string;
    }>;
    getOpenCodePluginDelivery?: () => OpenCodePluginDelivery;
    getOpenCodePluginSecretSupport?: () => boolean;
}
export { MANAGED_CONFIG_FILE_NAME };
export declare const createManagedConfigRuntime: ({ fsPromises, path, instanceDir, dataDir, env, agentToolRuntime, limitFailoverRuntime, readSettings, listExtensionSkillDirectories, listExtensionPluginDirectories, listExtensionPlugins, openchamberVersion, materializeAuthoringCommands, readPluginDenials, getOpenCodePluginDelivery, getOpenCodePluginSecretSupport, }: ManagedConfigDependencies) => {
    filePath: string;
    ownsConfigFile: () => boolean;
    buildManagedChildEnv: () => Promise<{
        OPENCODE_CONFIG: string;
    } | {
        OPENCODE_CONFIG_CONTENT: string;
    }>;
    managedChildMatches: (previousDir: string) => Promise<boolean>;
    useManagedChildDirectory: (directory: string) => void;
    refreshManagedConfigFile: ({ pluginOptions }?: {
        pluginOptions?: boolean | undefined;
    }) => Promise<{
        updated: boolean;
        reason?: undefined;
    } | {
        updated: boolean;
        reason: string;
    }>;
    syncExternalBridge: () => Promise<{
        active: boolean;
    } | {
        active: boolean;
    }>;
    stopPluginReloads: () => void;
    close: () => Promise<void>;
    readExternalBridgeToken: () => string | null;
    registerExternalBridgeRoutes: (app: Application, isLoadedIn: (directory: string) => Promise<boolean | null>) => void;
};

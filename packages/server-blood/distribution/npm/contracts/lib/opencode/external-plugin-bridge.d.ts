import type { OpenCodeClient } from '@opencode/client';
import type { Application } from '../shared/http-contracts.js';
import type { OpenCodePluginDelivery } from '../guests/opencode-plugin.js';
import { addGlobalPluginEntry, readGlobalPluginEntries, removeGlobalPluginEntry } from './plugins.js';
import type { ManagedConfigSettings } from './managed-config-file.js';
export declare const EXTERNAL_PLUGIN_ID = "openchamber";
export declare const EXTERNAL_BRIDGE_FILE_NAME = "runtime-bridge.json";
export declare const EXTERNAL_PLUGIN_RPC: {
    readonly rpcID: "openchamber";
    readonly method: 'prove';
};
export declare const isBridgePluginLoaded: (client: Pick<OpenCodeClient, 'plugin'> & { rpc: Pick<OpenCodeClient['rpc'], 'call'> }, token: string) => Promise<boolean | null>;
export interface ExternalBridgeToolFlags {
    control: boolean;
    schedule: boolean;
    web: boolean;
    memory: boolean;
    knowledge: boolean;
    notify: boolean;
    render: boolean;
    share: boolean;
    image: boolean;
    secret: boolean;
    usage: boolean;
    terminal: boolean;
    actions: boolean;
    workflow: boolean;
}
export interface ExternalBridgeSkillEntry {
    id: string;
    name: string;
    description?: string;
    path: string;
    content: string;
}
export interface ExternalBridgeCommandEntry {
    name: string;
    description: string;
    template: string;
}
export interface ExternalBridgePayload {
    version: 1;
    pid: number;
    instance: string | null;
    url: string;
    token: string;
    failoverEnabled: boolean;
    tools: ExternalBridgeToolFlags;
    skills: ExternalBridgeSkillEntry[];
    commands: ExternalBridgeCommandEntry[];
}
export interface ExternalPluginBridgeDependencies {
    fsPromises: Pick<typeof import('node:fs/promises'), 'mkdir' | 'writeFile' | 'rename' | 'rm' | 'readFile'> & Partial<Pick<typeof import('node:fs/promises'), 'readdir'>>;
    path: Pick<typeof import('node:path'), 'join' | 'basename'>;
    dataDir: string;
    pid?: number;
    readSettings: () => ManagedConfigSettings | null | Promise<ManagedConfigSettings | null>;
    ensureCredentials: () => {
        url: string;
        token: string;
    } | null;
    isExternalLocal: () => boolean;
    collectSkillsAndCommands?: () => Promise<{
        skills: ExternalBridgeSkillEntry[];
        commands: ExternalBridgeCommandEntry[];
    }>;
}
export declare const createExternalBridgePluginSource: (bridgeFilePath: string) => string;
export declare const collectSkillEntriesFromRoots: (fsPromises: Pick<typeof import('node:fs/promises'), 'readFile' | 'readdir'>, pathMod: Pick<typeof import('node:path'), 'join' | 'basename'>, roots: string[]) => Promise<ExternalBridgeSkillEntry[]>;
export declare const createExternalPluginBridgeRuntime: ({ fsPromises, path, dataDir, pid, readSettings, ensureCredentials, isExternalLocal, collectSkillsAndCommands, }: ExternalPluginBridgeDependencies) => {
    pluginDirectory: string;
    bridgeFilePath: string;
    isActive: () => boolean;
    readActiveToken: () => string | null;
    materializePlugin: () => Promise<string>;
    syncBridge: () => Promise<{
        active: boolean;
    }>;
    cleanupBridge: () => Promise<void>;
};
export interface ExternalPluginBridgeRouteDependencies {
    getBridge: () => ReturnType<typeof createExternalPluginBridgeRuntime> | null;
    getDelivery: () => OpenCodePluginDelivery;
    isLoadedIn?: (directory: string) => Promise<boolean | null>;
    waitForRemoval?: (directory: string) => Promise<void>;
    readGlobalEntries?: typeof readGlobalPluginEntries;
    addGlobalEntry?: typeof addGlobalPluginEntry;
    removeGlobalEntry?: typeof removeGlobalPluginEntry;
}
export declare const registerExternalPluginBridgeRoutes: (app: Application, { getBridge, getDelivery, isLoadedIn, waitForRemoval, readGlobalEntries, addGlobalEntry, removeGlobalEntry, }: ExternalPluginBridgeRouteDependencies) => void;

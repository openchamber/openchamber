import type { CommandEntity } from './config-v2.js';
import type { JsonObject } from '../shared/json-values.js';
declare function getCommandSources(commandName: string, workingDirectory: string | null): {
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
export type CommandConfig = {
    source: 'md';
    scope: 'project' | 'user' | null;
    path: string;
    legacy: boolean;
    config: CommandEntity;
} | {
    source: 'json' | 'none';
    scope: 'project' | 'user' | null;
    path: string | null;
    legacy: boolean;
    config: CommandEntity;
};
declare function getCommandConfig(commandName: string, workingDirectory: string | null): CommandConfig;
declare function createCommand(commandName: string, config: JsonObject | null | undefined, workingDirectory: string | null, scope?: string): {
    scope: "project" | "user";
    path: string;
};
declare function updateCommand(commandName: string, updates: JsonObject | null | undefined, workingDirectory: string | null): {
    source: string;
    scope: "project" | "user" | null;
    path: string;
};
declare function deleteCommand(commandName: string, workingDirectory: string | null): void;
export { getCommandSources, getCommandConfig, createCommand, updateCommand, deleteCommand, };

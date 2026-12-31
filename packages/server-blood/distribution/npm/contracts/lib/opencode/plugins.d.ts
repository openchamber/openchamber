import { parsedKindForSpec } from './plugin-spec.js';
import type { JsonObject, JsonValue } from '../shared/json-values.js';
import type { OpenCodeConfigLayers } from './config-files.js';
import type { PluginSwitchStore, PluginSwitchState } from './plugin-switches.js';
export type PluginScope = 'user' | 'project';
export type PluginParsedKind = ReturnType<typeof parsedKindForSpec>;
export interface PluginEntry {
    id: string;
    spec: string;
    options?: JsonObject;
    scope: PluginScope;
    kind: 'config';
    parsedKind: PluginParsedKind;
    sourcePath: string;
    resolvedPath: string | undefined;
    legacy: boolean;
    policyResource?: string;
    switchState?: PluginSwitchState;
}
export interface PluginFile {
    id: string;
    fileName: string;
    scope: PluginScope;
    kind: 'file' | 'package';
    absolutePath: string;
    resolvedPath: string;
}
export interface PluginInput {
    spec?: JsonValue | undefined;
    options?: JsonValue | undefined;
    scope?: JsonValue | undefined;
}
export interface PluginFileInput {
    fileName?: JsonValue | undefined;
    scope?: JsonValue | undefined;
    content?: unknown;
}
export interface ParsedPlugin {
    spec: string;
    options?: JsonObject;
}
declare function encodePluginId(prefix: string, value: string): string;
declare function decodePluginId(id: string): {
    prefix: string;
    value: string;
};
export declare function parsePluginRaw(raw: JsonValue | undefined): ParsedPlugin;
export declare function serializePluginEntry(entry: PluginInput | null | undefined): string | import("./config-v2-contracts.js").JsonPluginEntity;
declare function listPluginEntries(workingDirectory?: string | null, switchStore?: PluginSwitchStore | null): PluginEntry[];
declare function getPluginEntry(id: string, workingDirectory?: string | null, switchStore?: PluginSwitchStore | null): PluginEntry | null;
declare function readGlobalPluginEntries(layers?: OpenCodeConfigLayers): {
    path: string;
    targets: string[];
};
declare function addGlobalPluginEntry(directory: string): {
    path: string;
    added: boolean;
};
declare function removeGlobalPluginEntry(directory: string): {
    path: string;
    removed: boolean;
};
declare function createPluginEntry(entry: PluginInput, workingDirectory?: string | null): void;
declare function updatePluginEntry(id: string, updates: PluginInput | null | undefined, workingDirectory?: string | null, paired?: boolean): void;
declare function deletePluginEntry(id: string, workingDirectory?: string | null): void;
export declare function readSyncPluginEntries(configDir: string): import("./config-v2-contracts.js").JsonPluginEntity[];
export declare function importSyncPluginEntry(configDir: string, spec: string, mutate: (current: ReturnType<typeof readSyncPluginEntries>[number] | undefined) => 'put' | 'delete' | undefined): void;
declare function setPluginEntryEnabled(id: string, enabled: boolean, workingDirectory?: string | null, switchStore?: PluginSwitchStore | null): {
    changed: boolean;
    enabled: boolean;
    resource: string;
};
declare function setPluginFileEnabled(id: string, enabled: boolean, workingDirectory?: string | null, switchStore?: PluginSwitchStore | null): {
    changed: boolean;
    enabled: boolean;
    resource: string;
};
declare function listPluginDirFiles(workingDirectory?: string | null, switchStore?: PluginSwitchStore | null): ({
    id: string;
    fileName: string;
    scope: PluginScope;
    kind: 'file' | 'package';
    absolutePath: string;
    resolvedPath: string;
    policyResource: string;
    switchState: PluginSwitchState;
} | {
    id: string;
    fileName: string;
    scope: PluginScope;
    kind: 'file' | 'package';
    absolutePath: string;
    resolvedPath: string;
    policyResource: string;
})[];
declare function readPluginDirFile(id: string, workingDirectory?: string | null): {
    fileName: string;
    scope: PluginScope;
    content: string;
} | null;
declare function writePluginDirFile(file: PluginFileInput | null | undefined, workingDirectory?: string | null, opts?: {
    overwrite?: boolean;
}): void;
declare function deletePluginDirFile(id: string, workingDirectory?: string | null): void;
export { listPluginEntries, getPluginEntry, readGlobalPluginEntries, addGlobalPluginEntry, removeGlobalPluginEntry, createPluginEntry, updatePluginEntry, deletePluginEntry, setPluginEntryEnabled, setPluginFileEnabled, listPluginDirFiles, readPluginDirFile, writePluginDirFile, deletePluginDirFile, encodePluginId, decodePluginId };

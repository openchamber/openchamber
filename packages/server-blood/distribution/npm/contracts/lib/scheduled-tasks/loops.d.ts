import type { JsonObject } from '../shared/json-values.js';
export interface LoopDefinition {
    name: string;
    enabled: boolean;
    schedule: {
        kind: 'cron';
        cron: string;
        timezone?: string;
    };
    execution: {
        prompt: string;
        providerID: string;
        modelID: string;
        agent?: string;
        check?: string;
    };
}
export interface LoopFile {
    filePath: string;
    scope: 'user' | 'project';
}
export interface DiscoveredLoop extends LoopFile {
    definition: LoopDefinition | null;
    fingerprint?: string;
    accountImportId?: string;
    held?: boolean;
}
export declare const parseLoopDefinition: (filePath: string) => LoopDefinition | null;
export declare const loopFingerprint: (definition: LoopDefinition) => string;
export declare const isLoopCheckApproved: (loopFile: string, check: string, approvals: JsonObject) => boolean;
export declare const setLoopFileEnabled: (filePath: string, enabled: boolean) => boolean;
export declare const discoverLoopFiles: (projectPath: string | null | undefined) => LoopFile[];
export declare const discoverLoops: (projectPath: string | null | undefined) => DiscoveredLoop[];
export declare const readProjectLoops: (projectPath: string, logger: {
    warn?: (message: string, details: {
        projectPath: string;
        error: string;
    }) => void;
}) => Promise<DiscoveredLoop[] | null>;

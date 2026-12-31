import { type JsonObject } from '../../../vendor/account-core/index.js';
import { z } from 'zod';
import type { ApplyOp, ApplyResult, DirtyHint } from '../contracts.js';
export declare const configDocument: (config: JsonObject) => JsonObject;
export declare const mcpDefinition: (config: JsonObject, name: string) => import('../../opencode/config-v2-contracts.js').SectionLookup['value'] | undefined;
export declare const retainMcpCallback: (definition: JsonObject, previous: JsonObject | null) => void;
export declare const createConfigSyncStore: ({ file: jsonFile, dataDir, home, stagingKey, partition, canUseSecrets }: {
    file: string;
    dataDir: string;
    home: string;
    stagingKey: Uint8Array;
    partition?: string;
    canUseSecrets?: () => boolean;
}) => {
    readonly file: string;
    read: () => Record<string, z.JSONType>;
    project: (value: JsonObject, root: string[]) => {
        value: Record<string, z.JSONType>;
        machineBound: boolean;
        secrets: Map<string, string>;
    };
    materialize: (value: JsonObject, root: string[], current: JsonObject) => {
        value: Record<string, z.JSONType>;
        missing: boolean;
        used: Set<string>;
    };
    allowsRemoval: (values: Map<string, string>, retained: Set<string>) => boolean;
    cleanup: (used: Set<string>) => void;
    applySecret: (op: ApplyOp) => ApplyResult;
    listSecrets: () => {
        complete: boolean;
        entries: [string, string][];
    };
    watch(markDirty: (hint?: DirtyHint) => void): () => void;
};
export type ConfigSyncStore = ReturnType<typeof createConfigSyncStore>;

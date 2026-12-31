import { z } from 'zod';
import type { JsonValue } from '../shared/json-values.js';
import type { ScriptHistory } from './script-history.js';
export declare const SCRIPT_SOURCE = "script";
export declare const SCRIPT_CODE_MAX = 8000;
export declare const scriptAutomationName: (owner: string) => string;
export declare const SCRIPT: {
    readonly source: "script";
    readonly extension: 'OpenChamber';
    readonly title: 'Script';
    readonly description: string;
    readonly params: {
        readonly code: {
            readonly type: 'string';
            readonly description: "The script, at most 8000 characters";
            readonly required: true;
        };
        readonly minutes: {
            readonly type: 'number';
            readonly description: "Whole minutes between runs, 1 to 1440";
            readonly required: true;
        };
        readonly hours: {
            readonly type: 'number';
            readonly description: "How long to keep checking, 1 to 168 whole hours; 24 when left out";
        };
    };
};
declare const scriptArgsSchema: z.ZodObject<{
    code: z.ZodString;
    minutes: z.ZodNumber;
    hours: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>;
export type ScriptArgs = {
    code: string;
    minutes: number;
    hours: number;
};
export type ScriptArgsInput = Parameters<typeof scriptArgsSchema.safeParse>[0];
export declare const parseScriptArgs: (given: ScriptArgsInput) => {
    ok: true;
    args: ScriptArgs;
} | {
    ok: false;
    error: string;
};
export declare const wrapScript: (code: string) => string;
export type ScriptAutomationRequest = (fetchPath: string, init: {
    method: 'GET' | 'POST' | 'DELETE';
    body?: object;
}) => Promise<JsonValue | undefined>;
declare const failureSchema: z.ZodObject<{
    status: z.ZodOptional<z.ZodNumber>;
    detail: z.ZodOptional<z.ZodString>;
    message: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export declare const openCodeRefusal: (cause: Parameters<typeof failureSchema.safeParse>[0]) => string;
export declare const failureStatusOf: (cause: Parameters<typeof failureSchema.safeParse>[0]) => number | undefined;
export declare const readOpenCodeVersion: (request: ScriptAutomationRequest) => Promise<string | null>;
export declare const supportsScripts: (version: string | null) => boolean;
export declare const scriptsUnsupported: (version: string | null) => string;
export declare const createScriptAutomation: (request: ScriptAutomationRequest, input: {
    sessionID: string;
    args: ScriptArgs;
    owner: string;
    version: string;
}) => Promise<string>;
export type ScriptCheck = ({
    kind: 'waiting';
} & ScriptHistory) | {
    kind: 'fired';
    summary: string;
} | {
    kind: 'ended';
    reason: string;
};
export declare const checkScriptAutomation: (request: ScriptAutomationRequest, automationID: string) => Promise<ScriptCheck>;
export declare const removeScriptAutomation: (request: ScriptAutomationRequest, automationID: string) => Promise<void>;
export declare const listScriptAutomations: (request: ScriptAutomationRequest, owner: string) => Promise<{
    [x: string]: unknown;
    id: string;
    name: string;
    time: {
        created: number;
    };
}[]>;
export {};

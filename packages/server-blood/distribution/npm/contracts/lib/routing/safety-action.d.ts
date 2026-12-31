import { z } from 'zod';
import type { JsonObject, JsonValue } from '../shared/json-values.js';
export declare const jsonValueSchema: z.ZodType<JsonValue>;
export declare const jsonObjectSchema: z.ZodRecord<z.ZodString, z.ZodType<JsonValue, unknown, z.core.$ZodTypeInternals<JsonValue, unknown>>>;
export interface SafetyAction {
    type: string;
    metadata: JsonObject;
    patterns?: string[];
}
export interface PermissionEventFields {
    action: string;
    resources: string[];
    metadata?: JsonObject | undefined;
}
export interface ToolCallInput {
    name: string;
    input: JsonObject;
}
export declare const actionFromToolCall: ({ name, input }: ToolCallInput) => SafetyAction | null;
export declare const actionFromPermissionEvent: ({ action, resources, metadata }: PermissionEventFields) => SafetyAction;
export declare const safetyActionFor: (event: PermissionEventFields, call: ToolCallInput | null) => SafetyAction;

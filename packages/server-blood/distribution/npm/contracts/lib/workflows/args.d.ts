import { z } from 'zod';
import type { JsonValue } from '../shared/json-values.js';
declare const argSpecSchema: z.ZodObject<{
    type: z.ZodEnum<{
        array: "array";
        boolean: "boolean";
        integer: "integer";
        number: "number";
        string: "string";
        text: "text";
    }>;
    description: z.ZodOptional<z.ZodString>;
    required: z.ZodOptional<z.ZodBoolean>;
    default: z.ZodOptional<z.ZodJSONSchema>;
    enum: z.ZodOptional<z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodNumber]>>>;
    items: z.ZodOptional<z.ZodEnum<{
        integer: "integer";
        number: "number";
        string: "string";
    }>>;
}, z.core.$strict>;
export type WorkflowArgSpec = z.output<typeof argSpecSchema>;
export type WorkflowArgsSpec = Record<string, WorkflowArgSpec>;
type ArgsObject = {
    [key: string]: JsonValue | undefined;
};
export declare class WorkflowArgsError extends Error {
}
export declare const readArgsMeta: (declared: JsonValue | undefined) => WorkflowArgsSpec | null;
export declare const applyWorkflowArgs: (spec: WorkflowArgsSpec, given: JsonValue | undefined, mode: 'check' | 'defaults') => ArgsObject;
export {};

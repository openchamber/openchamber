import type { JsonValue } from '../shared/json-values.js';
import type { WorkflowInput } from './contracts.js';
export declare const validateJsonSchema: (schema: WorkflowInput['answer'], value: WorkflowInput['answer'], path?: readonly unknown[]) => string | null;
export declare const findSchemaContradiction: (schema: WorkflowInput['answer'], path?: readonly unknown[]) => string | null;
export declare const parseJsonAnswer: (text: string) => {
    value: JsonValue;
} | null;

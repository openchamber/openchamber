import type { ControlInput } from '../openchamber-control/contracts.js';
export declare const LINK_PARAMETER: {
    type: string;
    properties: {
        url: {
            type: string;
        };
        title: {
            type: string;
        };
        kind: {
            type: string;
            enum: string[];
            description: string;
        };
        identifier: {
            type: string;
            description: string;
        };
    };
    required: string[];
    additionalProperties: boolean;
};
export declare const SECRET_RUN_FIELDS: string[];
export declare const ACTION_PARAMETER_NAMES: Map<string, string[] | never[]>;
export declare const agentOnlyUsageError: (action: string, input: ControlInput) => "lastAssistant belongs to session.messages. To get a dispatched session's answer when it finishes, set returnResult" | "session.messages does not wait: it returns the current messages and sessionStatus. To get a session's answer when it finishes, dispatch the prompt with returnResult" | "wait is not available to agents: a dispatch returns at once. Set returnResult to have the session's final answer delivered to you when it finishes" | null;
export interface ParameterSchema {
    type: string | string[];
    description?: string;
    enum?: string[];
    properties?: Record<string, ParameterSchema>;
    items?: ParameterSchema;
    required?: string[];
    additionalProperties?: boolean;
    minimum?: number;
    maximum?: number;
    minItems?: number;
    maxItems?: number;
    maxLength?: number;
}
type ParameterGuards = Pick<typeof import('../shared/guards.js'), 'isRecord' | 'isString'>;
export declare const unknownParameterError: (input: ControlInput, names: readonly string[], schemas: Readonly<Record<string, ParameterSchema>>, action: string, guards: ParameterGuards, placeholderNames?: readonly string[]) => string | null;
export {};

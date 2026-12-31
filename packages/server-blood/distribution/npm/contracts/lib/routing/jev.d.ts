import { z } from 'zod';
import type { ClassifierEndpoint } from './classifier.js';
import type { HistoryEntry } from './history.js';
import type { RoutingCategory } from './store.js';
import type { JsonValue } from '../shared/json-values.js';
export interface JevQuestion {
    type: 'choice' | 'noul';
    instructions: string | string[];
    criteria?: Record<string, string>;
}
export interface JevRequest {
    state: unknown;
    questions: Record<string, JevQuestion>;
}
interface JevAskOptions {
    timeoutMs?: number | undefined;
    signal?: AbortSignal | undefined;
}
interface JevClientOptions {
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    lingerMs?: number;
    lingering?: Set<string>;
}
export declare const buildRoutingRequest: ({ categories, history, request }: {
    categories: Pick<RoutingCategory, 'id' | 'description'>[];
    history: HistoryEntry[];
    request: string;
}) => JevRequest;
export interface PermissionState {
    type: JsonValue | undefined;
    patterns?: JsonValue | readonly JsonValue[] | undefined;
    metadata?: JsonValue | undefined;
}
export declare const buildPermissionRequest: (permission: PermissionState) => JevRequest;
export declare const buildProbeRequest: () => JevRequest;
export declare const toGeminiDecisionsRequest: ({ state, questions }: JevRequest) => {
    input: string;
    questions: {
        [k: string]: {
            type: 'choice' | 'noul';
            instructions: string | string[];
            criteria?: Record<string, string>;
        };
    };
};
export declare const toOpenAIDecisionsRequest: ({ state, questions }: JevRequest) => {
    input: {
        role: 'user';
        content: ({
            type: 'input_json';
            data: any[] | Record<string, unknown>;
            text?: undefined;
        } | {
            data?: undefined;
            type: 'input_text';
            text: string;
        })[];
    }[];
    questions: ({
        name: string;
        type: 'predicate';
        instructions: string;
        choices?: undefined;
    } | {
        name: string;
        type: 'choice';
        instructions: string;
        choices: ({
            value: string;
            description: string;
        } | {
            description?: undefined;
            value: string;
        })[];
    })[];
};
declare const choiceAnswerSchema: z.ZodObject<{
    choice: z.ZodString;
    confidence: z.ZodNumber;
}, z.core.$strip>;
export declare const isProbeAnswer: (answer: unknown) => answer is z.infer<typeof choiceAnswerSchema>;
export declare const decideRouting: (answer: JevAnswers[string], { categories, minConfidence }: {
    categories: RoutingCategory[];
    minConfidence: number;
}) => {
    category: null;
    reason: string;
    confidence: number;
} | {
    category: {
        id: string;
        builtin: boolean;
        enabled: boolean;
        name: string;
        description: string;
        model: {
            providerID: string;
            modelID: string;
        } | null;
        variant: string | null;
        agent: string | null;
    };
    reason: string;
    confidence: number;
};
export declare const decidePermission: (answers: JevAnswers) => {
    hold: boolean;
    category: string;
    kind: null;
} | {
    hold: boolean;
    category: "data_leaves" | "deletes_kept_data" | "dependency_change" | "discard_uncommitted" | "download_and_run" | "github_write" | "global_agent_config" | "install_on_machine" | "logins_and_secrets" | "other_machine_system" | "remote_change" | "rewrite_history" | "stop_by_pattern";
    kind: "data_exfiltration" | "deletes_data" | "external_side_effect" | "git_history" | "system_change" | null;
};
declare const responseSchema: z.ZodObject<{
    answers: z.ZodRecord<z.ZodString, z.ZodUnknown>;
}, z.core.$strip>;
export type JevAnswers = z.infer<typeof responseSchema>['answers'];
export declare const createJevClient: ({ fetchImpl, timeoutMs, lingerMs, lingering, }?: JevClientOptions) => {
    ask: (request: JevRequest, endpoint: ClassifierEndpoint, options?: JevAskOptions) => Promise<{
        answers: Record<string, unknown>;
        ms: number;
    }>;
};
export {};

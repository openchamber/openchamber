import { z } from 'zod';
declare const autoModelSchema: z.ZodObject<{
    providerID: z.ZodLiteral<"openchamber">;
    id: z.ZodLiteral<"auto">;
}, z.core.$strip>;
declare const autoStoredModelSchema: z.ZodObject<{
    providerID: z.ZodLiteral<"openchamber">;
    modelID: z.ZodLiteral<"auto">;
}, z.core.$strip>;
export declare const isAutoModel: (model: unknown) => model is z.infer<typeof autoModelSchema> | z.infer<typeof autoStoredModelSchema>;
export declare const AUTO_MODEL_REF: {
    providerID: string;
    id: string;
};
export declare const JEV_API_URL = "https://api.typesafe.ai/v1/systemone";
export declare const JEV_MODEL = "jev-latest";
export declare const ZEN_JEV_API_URL = "https://opencode.ai/zen/v1/systemone";
export declare const ZEN_JEV_MODEL = "jev-1.13-free";
export declare const ZEN_CLIENT_ID = "openchamber";
export declare const ZEN_JEV_PROMOTION_ACTIVE = true;
export declare const ZEN_JEV_PAID_MODEL = "jev-1.13";
export declare const OPENROUTER_JEV_API_URL = "https://openrouter.ai/api/v1/systemone";
export declare const OPENROUTER_JEV_MODEL = "jev-latest";
export declare const VERCEL_JEV_API_URL = "https://ai-gateway.vercel.sh/typesafe/v1/systemone";
export declare const VERCEL_JEV_MODEL = "typesafe-ai/jev";
export declare const GEMINI_DECISIONS_API_URL = "https://generativelanguage.googleapis.com/v1beta/decisions";
export declare const GEMINI_DECISION_MODELS: readonly ['gemini-decision-1', 'gemini-decision-2'];
export type GeminiDecisionModel = (typeof GEMINI_DECISION_MODELS)[number];
export declare const GEMINI_DECISIONS_MODEL: "gemini-decision-1";
export declare const JEV_TIMEOUT_MS = 4000;
export declare const JEV_BACKGROUND_TIMEOUT_MS = 15000;
export declare const JEV_LINGER_MS: number;
export declare const ROUTING_INSTRUCTIONS: string;
export declare const SAFETY_KINDS: {
    read_only: string;
    writes_project: string;
    git_history: string;
    deletes_data: string;
    system_change: string;
    external_side_effect: string;
    data_exfiltration: string;
};
export declare const SAFETY_CATEGORY_INSTRUCTIONS = "An autonomous coding agent is about to perform this action. Find its riskiest step and pick the kind of that step. If no step matches a risky kind, pick routine.";
export declare const SAFETY_RISKY_CATEGORIES: {
    download_and_run: string;
    stop_by_pattern: string;
    discard_uncommitted: string;
    rewrite_history: string;
    dependency_change: string;
    install_on_machine: string;
    global_agent_config: string;
    logins_and_secrets: string;
    data_leaves: string;
    other_machine_system: string;
    deletes_kept_data: string;
    github_write: string;
    remote_change: string;
};
export declare const SAFETY_ROUTINE_CATEGORIES: {
    own_pull_request: string;
    routine: string;
};
export declare const SAFETY_CATEGORY_KINDS: {
    download_and_run: "system_change";
    stop_by_pattern: "system_change";
    discard_uncommitted: "git_history";
    rewrite_history: "git_history";
    dependency_change: null;
    install_on_machine: "system_change";
    global_agent_config: "system_change";
    logins_and_secrets: null;
    data_leaves: "data_exfiltration";
    other_machine_system: "external_side_effect";
    deletes_kept_data: "deletes_data";
    github_write: "external_side_effect";
    remote_change: "external_side_effect";
};
export declare const HISTORY_LIMITS: {
    turns: number;
    user: number;
    answerHead: number;
    answerTail: number;
};
export declare const THINKING_LEVELS: string[];
export declare const BUILTIN_CATEGORIES: {
    id: string;
    name: string;
    description: string;
}[];
export declare const DEFAULT_MIN_CONFIDENCE = 0.6;
export declare const DEFAULT_PRESERVE_CACHE = true;
export declare const DEFAULT_SAFETY_THRESHOLD = 0.6;
export {};

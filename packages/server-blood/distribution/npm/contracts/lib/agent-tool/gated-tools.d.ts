import { MODEL_REQUEST_HOOKS } from '../opencode/model-request-hooks.js';
export { SUBAGENT_CONTEXT_HOOK } from '../dispatch-results/subagent-context.js';
import { INTERIM_NOTE_ENTRY } from './interim-note.js';
export { INTERIM_NOTE_ENTRY, MODEL_REQUEST_HOOKS };
export declare const WORKFLOW_ANSWER_PARAMETER_PROPERTIES: {
    answer: {
        type: string;
        description: string;
    };
};
export declare const WORKFLOW_ANSWER_TOOL_DESCRIPTION = "Hand over your answer when your prompt asks for one matching a JSON Schema. It is checked on the spot: a mismatch says what to fix, so call again until it is accepted, then end your turn.";
export declare const REPORT_PARAMETER_PROPERTIES: {
    state: {
        type: string;
        enum: string[];
        description: string;
    };
    summary: {
        type: string;
        description: string;
    };
    waitingFor: {
        type: string;
        description: string;
    };
    waitingOn: {
        type: string;
        items: {
            type: string;
        };
        description: string;
    };
    minutes: {
        type: string;
        minimum: number;
        maximum: number;
        description: string;
    };
    question: {
        type: string;
        description: string;
    };
    waitOver: {
        type: string;
        description: string;
    };
};
export declare const REPORT_TOOL_DESCRIPTION = "Report where this session stands as the last call of every turn. The owner may defer routine results. Decisions and failures go through immediately. A mismatch says what to fix, so call again until accepted, then end your turn.";
export declare const SQUAD_REPORT_HOOK: string;
export declare const SQUAD_CLAIM = "\n          const session = args.action === \"report.send\" || args.action?.startsWith?.(\"squad.\")\n            ? await ctx.session?.get?.({ sessionID: context.sessionID }) : null\n          const link = (session?.data ?? session)?.metadata?.openchamber\n          const poolFence = link?.kind === \"workflow-agent\" ? link.poolFence : undefined";
export declare const FETCH_WHEN_SERVER_ANSWERS = "const fetchWhenServerAnswers = async (endpoint, init) => {\n  for (let attempt = 1; ; attempt += 1) {\n    try {\n      return await fetch(endpoint, init)\n    } catch (error) {\n      if (init.signal?.aborted || attempt >= 120) throw error\n      await new Promise((resolve) => setTimeout(resolve, 500))\n    }\n  }\n}\n\n";
export declare const REPORT_SUBAGENT_HOOK: string;
export declare const managedPermissionRules: ({ includeControl, includeWorkflow }?: {
    includeControl?: boolean | undefined;
    includeWorkflow?: boolean | undefined;
}) => {
    action: string;
    resource: string;
    effect: string;
}[];

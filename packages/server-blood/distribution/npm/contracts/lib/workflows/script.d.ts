import type { WorkflowArgsSpec } from './args.js';
import type { WorkflowTriggerMeta } from './triggers/meta.js';
export interface WorkflowScript {
    meta: {
        name: string;
        description: string;
        phases: string[];
        args: WorkflowArgsSpec | null;
    } & WorkflowTriggerMeta;
    body: string;
    typescript: boolean;
}
export declare class WorkflowScriptError extends Error {
    constructor(message: string);
}
export declare const parseWorkflowScript: (source: string, checkGlobals?: boolean) => WorkflowScript;
export declare const plannedPhases: ({ meta, body }: WorkflowScript) => string[];

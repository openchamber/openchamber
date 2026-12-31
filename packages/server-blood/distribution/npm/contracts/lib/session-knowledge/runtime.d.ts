import type { KnowledgeEntries, KnowledgeInput, KnowledgeNote, KnowledgePlan, KnowledgeSummary, MemoryIndex, MemoryIndexMeasurement, SessionKnowledgeDependencies, SessionPins } from './contracts.js';
import type { PinCopy } from './contracts.js';
export declare const KNOWLEDGE_ENTRY_KEYS: {
    readonly checkout: 'openchamber.checkout';
    readonly pinned: 'openchamber.pinned';
    readonly memory: 'openchamber.memory';
    readonly guidance: 'openchamber.guidance';
    readonly naming: 'openchamber.naming';
    readonly machines: 'openchamber.machines';
    readonly actions: 'openchamber.actions';
    readonly render: 'openchamber.render';
    readonly secrets: 'openchamber.secrets';
    readonly workflow: 'openchamber.workflow';
    readonly cards: 'openchamber.cards';
    readonly memoryRules: 'openchamber.memory-rules';
    readonly responseStyle: 'openchamber.response-style';
    readonly extensions: 'openchamber.extensions';
    readonly lead: 'openchamber.lead';
    readonly leadBrief: 'openchamber.lead-brief';
    readonly teamRules: 'openchamber.team-rules';
    readonly authority: 'openchamber.authority';
    readonly leadDecisions: 'openchamber.lead-decisions';
};
export declare const SESSION_LINK_GUIDANCE: string;
export declare const WORK_NAME_GUIDANCE = "Call work.name once the task is clear: up to 4 words naming the task, never a step, in the language of the user's latest message. A branch name stays in English. Rename only for a different task. Keep user names.";
export declare const WAIT_GUIDANCE: string;
export declare const DISPATCH_GUIDANCE: string;
export declare const WAKE_REPLY_GUIDANCE = "After a background or session wake, say in your final reply what changed since your last one and repeat outstanding questions, decisions and user steps. Do not recap earlier findings.";
export declare const directToolsGuidance: (names: string[]) => string;
export declare const RENDER_PAGE_GUIDANCE: string;
export declare const LEAD_ASKING_GUIDANCE: string;
export declare const measureMemoryIndex: ({ global, project }: Pick<MemoryIndex, 'global' | 'project'>) => MemoryIndexMeasurement;
export declare const REPLY_COMMAND_GUIDANCE = "Commands for the user to run: reply with a ```bash fence and end turn. Run uses the session folder without stdin; no prompts. Continue automatically on output.";
export declare const WORKFLOW_GUIDANCE: string;
export declare const SECRET_REQUEST_GUIDANCE = "Always request API keys, tokens, passwords and other secrets privately via openchamber_secret (action \"secret.request\" for a file, \"secret.run\" for a command). Never ask for them in chat text. Call secret.list before asking for a new one and reuse a listed name exactly.";
export declare const PROJECT_ACTIONS_GUIDANCE = "Start this app via saved actions.list then actions.run (tools.openchamber_actions in execute or direct if unavailable). Avoid duplicate shell runs.";
export declare const MACHINES_GUIDANCE = "machines.list: free slots and project folders. Target remote work by {kind:\"node\",node:\"id or name\"} (session.create, models.search). session.create also takes {kind:\"auto\"} for most slots including local. Use project-relative prompts. Missing project: project menu \u2192 Use on a machine\u2026.";
export declare const WORKFLOW_MACHINES_GUIDANCE = "Workflow agent target: {kind:\"node\",node:\"name\"} or {kind:\"auto\"} (includes local); omit with forkFrom. Remote uses host default model, needs project there and relative paths.";
export declare const buildKnowledgeEntries: ({ notes, plans, memory, linking, naming, rendering, secrets, workflows, projectActions, machines, checkout, responseStyleInstruction, extensions, lead }: KnowledgeInput) => KnowledgeEntries;
export declare const createSessionKnowledgeRuntime: (dependencies: SessionKnowledgeDependencies) => {
    collect: (directory: string, pins?: SessionPins | null, send?: {
        sessionId: string;
        nextAgent?: string | undefined;
    }) => Promise<{
        notes: KnowledgeNote[] | undefined;
        plans: KnowledgePlan[] | undefined;
        memory: MemoryIndex;
        linking: boolean;
        naming: boolean;
        rendering: boolean;
        secrets: boolean;
        workflows: boolean;
        projectActions: boolean;
        machines: boolean;
        checkout: {
            directory: string;
            branch: string;
            placeholder: boolean;
        } | null;
        toolHost: boolean | null;
    }>;
    collectSummary: (directory: string, pins?: SessionPins) => Promise<KnowledgeSummary>;
    collectSummaryForSession: (sessionId: string, directory: string) => Promise<KnowledgeSummary>;
    sync: (sessionId: string, directory: string, responseStyleInstruction?: string | null, nextAgent?: string) => Promise<boolean>;
    syncTeam: (sessionId: string, directory: string, update: {
        owner: string;
        hub?: string;
        rules?: string | undefined;
        authority?: string | undefined;
    }) => Promise<boolean>;
    syncLeadBrief: (sessionId: string, directory: string, decisions?: string) => Promise<boolean>;
    readPins: (session?: {
        metadata?: unknown;
    } | null) => SessionPins;
    setPin: (sessionId: string, directory: string, kind: 'note' | 'plan', id: string, pinned: boolean, copy?: Pick<PinCopy, 'body' | 'title'>) => Promise<SessionPins>;
};

import type { ControlInput, SessionActionResult } from './contracts.js';

interface SessionPayload {
    directory?: string;
    projectId?: string;
    title?: string;
    prompt?: string;
    model?: string;
    agent?: string;
    variant?: string;
    goal?: boolean;
    goalTokenBudget?: unknown;
    worktree?: { name?: string; branchName?: string; startRef?: string; existingBranch?: string };
    setUpstream?: boolean;
    messageId?: string;
    pullRequest?: unknown;
    promptedBySessionId?: string;
}
interface Handoff {
    text: string;
    directory: string;
    title?: string | undefined;
    authority?: string | undefined;
    model?: string | undefined;
    agent?: string | undefined;
    variant?: string | undefined;
}
export declare function sessionPayload(input: ControlInput, directory: string | null, promptedBy: string | null): SessionPayload;
export declare function recoveryHandoff(payload: SessionPayload, result: SessionActionResult, authority: ControlInput['authority']): Handoff | undefined;
export declare function connectProviderRecovery(
    dispatchResults: { setProviderReplacement?: (replace: (owner: string, assignment: Handoff) => Promise<string>) => void } | null,
    sessionService: Pick<ReturnType<typeof import('../openchamber-sessions/routes.js').createOpenChamberSessionService>, 'create'>,
): void;

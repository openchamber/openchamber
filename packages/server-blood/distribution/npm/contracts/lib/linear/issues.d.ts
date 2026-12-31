import type { LinearConnected, LinearIssue, LinearIssueListOptions, LinearIssueLiveSummary, LinearIssueRef, LinearIssueSummary, LinearWorkflowState } from './issue-contracts.js';
export declare function parseLinearIssueRef(value: string | null | undefined): LinearIssueRef | null;
export declare function listLinearIssues({ query, cursor, status, assignee, teamId, priority }?: LinearIssueListOptions): Promise<LinearConnected<{
    connected: true;
    issues: LinearIssueSummary[];
    cursor: string | null;
    hasMore: boolean;
}>>;
export declare function getLinearIssue(id: string | null | undefined): Promise<{
    connected: false;
} | {
    connected: boolean;
    issue: null;
} | ({
    connected: true;
} & {
    connected: true;
    issue: LinearIssue | null;
})>;
export declare function getLinearIssueSummaries(identifiers: readonly string[], { now }?: {
    now?: () => number;
}): Promise<LinearConnected<{
    connected: true;
    issues: LinearIssueLiveSummary[];
}>>;
export declare function listLinearIssueStates(teamId: string | null | undefined): Promise<LinearConnected<{
    connected: true;
    states: LinearWorkflowState[];
}>>;
export declare function updateLinearIssue({ id, stateId }?: {
    id?: unknown;
    stateId?: unknown;
}): Promise<LinearConnected<{
    connected: true;
    issue: LinearIssue | null;
}>>;
export declare function createLinearIssueComment({ issueId, body, organizationId }?: {
    issueId?: string | null;
    body?: unknown;
    organizationId?: string | null;
}): Promise<{
    connected: false;
} | {
    connected: boolean;
    comment: null;
} | ({
    connected: true;
} & {
    connected: true;
    comment: {
        id: string;
    } | null;
})>;

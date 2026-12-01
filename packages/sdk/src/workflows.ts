import type { Envelope, GuestCall } from './wire.ts';

export const GUEST_WORKFLOW_RUNS_MAX = 100;
export const GUEST_WORKFLOW_AGENTS_MAX = 100;
export const GUEST_WORKFLOW_PHASES_MAX = 100;
export const GUEST_WORKFLOW_ID_MAX = 1024;
export const GUEST_WORKFLOW_NAME_MAX = 64;
export const GUEST_WORKFLOW_DESCRIPTION_MAX = 500;
export const GUEST_WORKFLOW_PHASE_TITLE_MAX = 120;
export const GUEST_WORKFLOW_RUN_STATES = ['awaiting-approval', 'running', 'waiting', 'completed', 'failed', 'stopped', 'declined'] as const;
export const GUEST_WORKFLOW_AGENT_STATES = ['queued', 'running', 'completed', 'failed', 'stopped'] as const;

export type GuestWorkflowAgent = {
  index: number;
  phase: string | null;
  state: typeof GUEST_WORKFLOW_AGENT_STATES[number];
  sessionId: string | null;
  startedAt: number | null;
  endedAt: number | null;
};

export type GuestWorkflowRun = {
  id: string;
  sessionId: string;
  name: string;
  description: string;
  state: typeof GUEST_WORKFLOW_RUN_STATES[number];
  attempt: number;
  createdAt: number;
  startedAt: number | null;
  endedAt: number | null;
  currentPhase: string | null;
  phases: string[];
  agents: GuestWorkflowAgent[];
  agentsTotal: number;
};

export type GuestWorkflowRunsSnapshot = {
  kind: 'workflow-runs';
  sessionId: string;
  state: 'loading' | 'ready' | 'error' | 'unavailable';
  runs: GuestWorkflowRun[];
  runsTotal: number;
  complete: boolean;
};

export type GuestWorkflowRunRequest = { sessionId: string; runId: string };
export type GuestWorkflowRunsListOptions = { runsOffset?: number | undefined };
export type GuestWorkflowRunsListRequest = { sessionId: string } & GuestWorkflowRunsListOptions;
export type GuestWorkflowRunsSubscription = { subscriptionId: string; sessionId: string };
export type HostWorkflowRunsMessage = Envelope & {
  type: 'workflow-runs';
  payload: { subscriptionId: string; snapshot: GuestWorkflowRunsSnapshot; terminal?: true | undefined };
};
export type GuestWorkflowMessage =
  | GuestCall<'workflow-runs-list', GuestWorkflowRunsListRequest>
  | GuestCall<'workflow-runs-subscribe', GuestWorkflowRunsSubscription>
  | GuestCall<'workflow-runs-unsubscribe', { subscriptionId: string }>
  | GuestCall<'workflow-run-open', GuestWorkflowRunRequest>;

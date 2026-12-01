import { z } from 'zod';
import { envelope } from './wire-schemas.ts';
import { GUEST_WORKFLOW_AGENTS_MAX, GUEST_WORKFLOW_DESCRIPTION_MAX, GUEST_WORKFLOW_ID_MAX, GUEST_WORKFLOW_NAME_MAX, GUEST_WORKFLOW_PHASES_MAX, GUEST_WORKFLOW_PHASE_TITLE_MAX, GUEST_WORKFLOW_RUNS_MAX } from './workflows.ts';

const workflowId = z.string().min(1).max(GUEST_WORKFLOW_ID_MAX).refine((value) => Boolean(value.trim()));
const workflowSession = z.object({ sessionId: workflowId }).strict();
const subscription = z.object({ subscriptionId: z.string().min(1).max(128) }).strict();
const phaseTitle = z.string().max(GUEST_WORKFLOW_PHASE_TITLE_MAX);

export const workflowRunsSnapshot = z.object({
  kind: z.literal('workflow-runs'),
  sessionId: workflowId,
  state: z.enum(['loading', 'ready', 'error', 'unavailable']),
  runsTotal: z.number().int().nonnegative(),
  complete: z.boolean(),
  runs: z.array(z.object({
    id: workflowId,
    sessionId: workflowId,
    name: z.string().max(GUEST_WORKFLOW_NAME_MAX),
    description: z.string().max(GUEST_WORKFLOW_DESCRIPTION_MAX),
    state: z.enum(['awaiting-approval', 'running', 'completed', 'failed', 'stopped', 'declined']),
    attempt: z.number(),
    createdAt: z.number(),
    startedAt: z.number().nullable(),
    endedAt: z.number().nullable(),
    currentPhase: phaseTitle.nullable(),
    phases: z.array(phaseTitle).max(GUEST_WORKFLOW_PHASES_MAX),
    agentsTotal: z.number().int().nonnegative(),
    agents: z.array(z.object({
      index: z.number().int().nonnegative().max(GUEST_WORKFLOW_AGENTS_MAX - 1),
      phase: phaseTitle.nullable(),
      state: z.enum(['queued', 'running', 'completed', 'failed', 'stopped']),
      sessionId: z.string().nullable(),
      startedAt: z.number().nullable(),
      endedAt: z.number().nullable(),
    })).max(GUEST_WORKFLOW_AGENTS_MAX),
  })).max(GUEST_WORKFLOW_RUNS_MAX),
}).refine(({ sessionId, state, runs, runsTotal, complete }) => runsTotal >= runs.length
  && runs.every((run) => run.sessionId === sessionId && run.agentsTotal >= run.agents.length)
  && (!complete || (state === 'ready' && runsTotal === runs.length && runs.every((run) => run.agentsTotal === run.agents.length))));

export const hostWorkflowRunsMessage = z.object({
  ...envelope,
  type: z.literal('workflow-runs'),
  payload: subscription.extend({ snapshot: workflowRunsSnapshot, terminal: z.literal(true).optional() }),
});

const call = { ...envelope, id: z.string().min(1) };
export const guestWorkflowMessages = [
  z.object({ ...call, type: z.literal('workflow-runs-list'), payload: workflowSession.extend({ runsOffset: z.number().int().nonnegative().optional() }) }),
  z.object({ ...call, type: z.literal('workflow-runs-subscribe'), payload: subscription.extend({ sessionId: workflowId }) }),
  z.object({ ...call, type: z.literal('workflow-runs-unsubscribe'), payload: subscription }),
  z.object({ ...call, type: z.literal('workflow-run-open'), payload: workflowSession.extend({ runId: workflowId }) }),
] as const;

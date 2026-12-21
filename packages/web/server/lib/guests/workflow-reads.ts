import express from 'express';
import { z } from 'zod';
import {
  GUEST_WORKFLOW_AGENTS_MAX, GUEST_WORKFLOW_DESCRIPTION_MAX, GUEST_WORKFLOW_NAME_MAX,
  GUEST_WORKFLOW_PHASES_MAX, GUEST_WORKFLOW_PHASE_TITLE_MAX, GUEST_WORKFLOW_RUNS_MAX,
  isGuestApproved, requestedGuestCapabilities, type GuestWorkflowRunsSnapshot,
} from '@openchamber/sdk';
import { isUnderNodesRoot } from '../nodes/paths.js';
import { asControlError, OpenChamberControlError } from '../openchamber-control/error.js';
import type { Application } from '../shared/http-contracts.js';
import type { WorkflowServices } from '../workflows/services.js';
import type { InstalledGuest } from './catalog.js';

const identifier = z.string().trim().min(1).max(1024);
const requestSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('list'), storageId: identifier, sessionId: identifier, runsOffset: z.number().int().nonnegative().optional() }),
  z.object({ operation: z.literal('open'), storageId: identifier, sessionId: identifier, runId: identifier, frameDirectory: z.string().min(1), visibleDirectory: z.string().min(1) }),
]);

type GuestWorkflowRead = z.infer<typeof requestSchema>;
type WorkflowSummary = Awaited<ReturnType<WorkflowServices['list']>>[number];
type GuestWorkflowDependencies = {
  loadGuest: (id: string | undefined) => Promise<InstalledGuest | null>;
  resolveSessionDirectory: (sessionId: string) => Promise<string | null>;
  resolveProjectId: (directory: string) => Promise<string | null>;
  list: WorkflowServices['list'];
  isEnabled: () => Promise<boolean>;
};

const snapshotOf = (sessionId: string, runs: WorkflowSummary[], runsOffset: number): GuestWorkflowRunsSnapshot => {
  const end = Math.max(0, runs.length - runsOffset);
  const page = runs.slice(Math.max(0, end - GUEST_WORKFLOW_RUNS_MAX), end);
  return {
    kind: 'workflow-runs', sessionId, state: 'ready', runsTotal: runs.length,
    complete: page.length === runs.length
      && page.every((run) => run.agents.length <= GUEST_WORKFLOW_AGENTS_MAX && run.phases.length <= GUEST_WORKFLOW_PHASES_MAX
        && [run.currentPhase, ...run.phases, ...run.agents.map((agent) => agent.phase)]
          .every((title) => (title?.length ?? 0) <= GUEST_WORKFLOW_PHASE_TITLE_MAX)),
    runs: page.map((run) => ({
      id: run.id, sessionId, state: run.state, attempt: run.attempt, createdAt: run.createdAt,
      name: run.name.slice(0, GUEST_WORKFLOW_NAME_MAX), description: run.description.slice(0, GUEST_WORKFLOW_DESCRIPTION_MAX),
      startedAt: run.startedAt ?? null, endedAt: run.endedAt ?? null,
      currentPhase: run.currentPhase?.slice(0, GUEST_WORKFLOW_PHASE_TITLE_MAX) ?? null,
      phases: run.phases.slice(0, GUEST_WORKFLOW_PHASES_MAX).map((phase) => phase.slice(0, GUEST_WORKFLOW_PHASE_TITLE_MAX)),
      agentsTotal: run.agents.length,
      agents: run.agents.slice(0, GUEST_WORKFLOW_AGENTS_MAX).map((agent, index) => ({
        index, phase: agent.phase?.slice(0, GUEST_WORKFLOW_PHASE_TITLE_MAX) ?? null, state: agent.state,
        sessionId: agent.sessionId ?? null, startedAt: agent.startedAt ?? null, endedAt: agent.endedAt ?? null,
      })),
    })),
  };
};

const refuse = (code: string, message: string, status: number) => new OpenChamberControlError(message, status, { code });

const requireLocal = (directory: string) => {
  if (isUnderNodesRoot(directory)) throw refuse('UNSUPPORTED', 'Extensions cannot read workflow runs on a paired machine.', 403);
};

export const registerGuestWorkflowReads = (app: Application, deps: GuestWorkflowDependencies) => {
  const authorize = async (id: string | undefined, { storageId }: GuestWorkflowRead) => {
    const guest = await deps.loadGuest(id);
    if (!guest || guest.storageId !== storageId) throw refuse('NOT_FOUND', 'That extension installation is not available.', 404);
    const requested = requestedGuestCapabilities(guest);
    const grants = guest.capabilityGrants;
    if (guest.enabled === false || !isGuestApproved({ requested, granted: grants })
      || !requested.includes('workflows') || !grants.includes('workflows')) {
      throw refuse('NOT_GRANTED', 'This extension is not allowed to read workflow runs.', 403);
    }
  };

  app.post('/api/guests/:id/workflow-reads', express.json({ limit: '16kb' }), async (req, res) => {
    const parsed = requestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'HOST_REJECTED', message: 'Invalid workflow read.' });
    const input = parsed.data;
    const { sessionId } = input;
    try {
      await authorize(req.params.id, input);
      if (!await deps.isEnabled()) {
        if (input.operation === 'open') throw refuse('UNSUPPORTED', 'Workflows are unavailable.', 403);
        return res.json({ kind: 'workflow-runs', sessionId, state: 'unavailable', runs: [], runsTotal: 0, complete: false });
      }
      const directory = await deps.resolveSessionDirectory(sessionId);
      if (!directory) throw refuse('NOT_FOUND', 'That session is not available.', 404);
      requireLocal(directory);
      const runs = (await deps.list({ sessionId })).filter((run) => run.parentSessionId === sessionId && !isUnderNodesRoot(run.directory));
      if (input.operation === 'open') {
        requireLocal(input.frameDirectory);
        requireLocal(input.visibleDirectory);
        const run = runs.find(({ id }) => id === input.runId);
        if (!run) throw refuse('NOT_FOUND', 'That workflow run is not in this session.', 404);
        const [project, session, frame, visible] = await Promise.all(
          [run.directory, directory, input.frameDirectory, input.visibleDirectory].map(deps.resolveProjectId),
        );
        if (!project || project !== session || project !== frame || project !== visible) {
          throw refuse('HOST_REJECTED', 'That workflow run belongs to another project.', 403);
        }
      }
      await authorize(req.params.id, input);
      return input.operation === 'open' ? res.json({ allowed: true }) : res.json(snapshotOf(sessionId, runs, input.runsOffset ?? 0));
    } catch (error) {
      const refusal = asControlError(error, 'Could not read workflow runs.');
      const status = Number(refusal.statusCode) || 500;
      return res.status(status).json({
        error: status >= 500 ? 'HOST_UNAVAILABLE' : refusal.code,
        message: status >= 500 ? 'Could not read workflow runs.' : refusal.message,
      });
    }
  });
};

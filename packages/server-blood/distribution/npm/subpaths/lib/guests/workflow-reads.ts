import express from 'express';
import { z } from 'zod';
import {
  GUEST_WORKFLOW_AGENTS_MAX, GUEST_WORKFLOW_DESCRIPTION_MAX, GUEST_WORKFLOW_NAME_MAX, GUEST_WORKFLOW_PHASES_MAX,
  GUEST_WORKFLOW_PHASE_TITLE_MAX, GUEST_WORKFLOW_RUNS_MAX, isGuestApproved, requestedGuestCapabilities,
  type GuestWorkflowRunsSnapshot,
} from '@openchamber/sdk';
import { binding } from '../../native.js';
import { isUnderNodesRoot } from '../nodes/paths.js';
import { asControlError, OpenChamberControlError } from '../openchamber-control/error.js';
import type * as API from '../../../contracts/lib/guests/workflow-reads.js';

const id = z.string().trim().min(1).max(1024);
const directory = z.string().min(1);
const request = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('list'), storageId: id, sessionId: id, runsOffset: z.number().int().nonnegative().optional() }),
  z.object({ operation: z.literal('open'), storageId: id, sessionId: id, runId: id, frameDirectory: directory, visibleDirectory: directory }),
]);
const limits = {
  agents: GUEST_WORKFLOW_AGENTS_MAX, phases: GUEST_WORKFLOW_PHASES_MAX, title: GUEST_WORKFLOW_PHASE_TITLE_MAX,
  name: GUEST_WORKFLOW_NAME_MAX, description: GUEST_WORKFLOW_DESCRIPTION_MAX,
};
type Deps = Parameters<typeof API.registerGuestWorkflowReads>[1];
type Runs = Awaited<ReturnType<Deps['list']>>;
const view = binding<(snapshot: Omit<GuestWorkflowRunsSnapshot, 'runs'>, page: Runs, caps: typeof limits) =>
  GuestWorkflowRunsSnapshot>('spaces.guestRunView');
function deny(status: number, code: string, message: string): never {
  throw new OpenChamberControlError(message, status, { code });
}
function local(path: string) {
  if (isUnderNodesRoot(path)) deny(403, 'UNSUPPORTED', 'Extensions cannot read workflow runs on a paired machine.');
}
export const registerGuestWorkflowReads: typeof API.registerGuestWorkflowReads = (app, deps) => {
  async function authorize(guestId: string | undefined, storageId: string) {
    const guest = await deps.loadGuest(guestId);
    if (!guest || guest.storageId !== storageId) deny(404, 'NOT_FOUND', 'That extension installation is not available.');
    const requested = requestedGuestCapabilities(guest);
    const granted = guest.capabilityGrants;
    if (guest.enabled === false || !isGuestApproved({ requested, granted }) ||
        !requested.includes('workflows') || !granted.includes('workflows')) {
      deny(403, 'NOT_GRANTED', 'This extension is not allowed to read workflow runs.');
    }
  }
  app.post('/api/guests/:id/workflow-reads', express.json({ limit: '16kb' }), async (req, res) => {
    const input = request.safeParse(req.body).data;
    if (!input) return res.status(400).json({ error: 'HOST_REJECTED', message: 'Invalid workflow read.' });
    const { sessionId, storageId } = input;
    const kind = 'workflow-runs';
    try {
      await authorize(req.params.id, storageId);
      if (!await deps.isEnabled()) {
        if (input.operation === 'open') deny(403, 'UNSUPPORTED', 'Workflows are unavailable.');
        return res.json({ kind, sessionId, state: 'unavailable', runs: [], runsTotal: 0, complete: false });
      }
      const root = await deps.resolveSessionDirectory(sessionId);
      if (!root) deny(404, 'NOT_FOUND', 'That session is not available.');
      local(root);
      const runs = (await deps.list({ sessionId })).filter(row => row.parentSessionId === sessionId && !isUnderNodesRoot(row.directory));
      if (input.operation === 'open') {
        local(input.frameDirectory);
        local(input.visibleDirectory);
        const run = runs.find(row => row.id === input.runId);
        if (!run) deny(404, 'NOT_FOUND', 'That workflow run is not in this session.');
        const paths = [run.directory, root, input.frameDirectory, input.visibleDirectory];
        const [project, ...others] = await Promise.all(paths.map(deps.resolveProjectId));
        if (!project || others.some(value => value !== project)) deny(403, 'HOST_REJECTED', 'That workflow run belongs to another project.');
      }
      await authorize(req.params.id, storageId);
      if (input.operation === 'open') return res.json({ allowed: true });
      const end = Math.max(0, runs.length - (input.runsOffset ?? 0));
      const page = runs.slice(Math.max(0, end - GUEST_WORKFLOW_RUNS_MAX), end);
      return res.json(view({ kind, sessionId, state: 'ready', runsTotal: runs.length, complete: page.length === runs.length }, page, limits));
    } catch (error) {
      const fallback = 'Could not read workflow runs.';
      const failure = asControlError(error, fallback);
      const status = Number(failure.statusCode) || 500;
      return res.status(status).json(status >= 500 ? { error: 'HOST_UNAVAILABLE', message: fallback }
        : { error: failure.code, message: failure.message });
    }
  });
};

import { createHash } from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { binding } from '../../native.js';
import { capAnswerText } from '../dispatch-results/result-text.js';
import { AGENTS_OFF } from '../nodes/agent-actions.js';
import { NO_TRANSIT } from '../nodes/no-transit.js';
import { isSpaceKey, isUnderNodesRoot } from '../nodes/paths.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { isSessionNotFound } from '../openchamber-sessions/session-metadata-store.js';
import { WORKFLOW_PARKED, WorkflowAgentStopped } from '../workflows/agent-session.js';
import { agentTurnKey, MACHINE_AGENT_PATH, machineAgentRequestSchema } from '../workflows/machine-agents.js';
import { NODE_SQUAD_CAPABILITY, NODE_SQUAD_COORDINATOR, NODE_SQUAD_COORDINATOR_WAIT, NODE_SQUAD_PEERS } from './status.js';
import { openMachineWorkflowTurn } from './workflow-turn-store.js';
import type { Request, Response } from '../shared/http-contracts.js';
import type { OutboxEntry } from '../../../contracts/lib/node-self/outbox.js';
import type { HubCaller } from '../../../contracts/lib/node-self/routes.js';
import type { SlotReservation } from '../../../contracts/lib/node-self/slots.js';
import type * as API from '../../../contracts/lib/node-self/workflow-agents.js';
import type { TurnUsage, WorkflowSchema, WorkflowTurnOutcome } from '../../../contracts/lib/workflows/contracts.js';
export type { NodeWorkflowAgentsOptions } from '../../../contracts/lib/node-self/workflow-agents.js';

type Input = z.output<typeof machineAgentRequestSchema>;
type Admission = Extract<Input, { action: 'workflow-agent.start' | 'workflow-agent.follow-up' }>;
type Attach = Extract<Input, { action: 'workflow-agent.attach' }>['input'];
type File = Awaited<ReturnType<typeof openMachineWorkflowTurn>>;
type Receipt = { sessionId: string; afterIdleId: string | null };
type Turn = {
  hub: string; runId: string; agentKey: string; directory: string; title: string;
  schema: WorkflowSchema | undefined; requestId?: string | undefined; coordinator?: boolean | undefined;
};
const entryOf = binding<(turn: Turn, sessionId: string, key: string, outcome: WorkflowTurnOutcome, usage: TurnUsage | null, id: string, text: string, at: string) => OutboxEntry>('spaces.agentReport');
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
export const turnEntryId = (hub: string, turn: string) => `msg_${sha(`${hub}\n${turn}`).slice(0, 40)}`;
const storageKey = (hub: string, requestId: string) => sha(JSON.stringify([hub, requestId]));
const isPool = (runId: string) => runId.startsWith('pool_');
const failed = (message: string): WorkflowTurnOutcome => ({ state: 'error', text: '', errorMessage: message });
const cancelled = () => new OpenChamberControlError('The hub cancelled this workflow admission', 409, { code: 'workflow_admission_cancelled' });
const goneMessage = (id: string) => `Session ${id} no longer exists on the machine`;
const squadStatus = z.object({ tasks: z.array(z.object({
  key: z.string(), sessionId: z.string().optional(), parked: z.string().optional(), waitSince: z.number().optional(),
})) });
const messageOf = <Failure,>(error: Failure) => error instanceof Error ? error.message : '';
const ignore = () => undefined;

export const createNodeWorkflowAgents: typeof API.createNodeWorkflowAgents = ({
  dataDir, sessions, holdAnswer, outbox, reserveSlot, trackStart, schemaEnabled, poolMailbox, syncTeam, now = Date.now, logger = console,
}) => {
  const lifetime = new AbortController();
  const armed = new Map<string, AbortController>();
  const active = new Set<AbortController>();
  const admissions = new Map<string, { ready: Promise<Receipt>; abort: AbortController }>();
  const watchKey = (hub: string, { sessionId, afterIdleId }: Receipt) => turnEntryId(hub, agentTurnKey(sessionId, afterIdleId));

  async function report(turn: Turn, receipt: Receipt, outcome: WorkflowTurnOutcome) {
    const store = outbox();
    if (!store) throw new Error('the outbox for other machines is not ready');
    const { sessionId, afterIdleId } = receipt;
    const usage = await sessions.readUsage({ directory: turn.directory, sessionId }).catch(() => null);
    await store.write(entryOf(turn, sessionId, agentTurnKey(sessionId, afterIdleId), outcome, usage, watchKey(turn.hub, receipt),
      capAnswerText(outcome.text, sessionId), new Date(now()).toISOString()));
  }
  function hold(sessionId: string, turn: Turn, file: File | null, signal: AbortSignal) {
    const answer = file?.saved?.answer;
    const release = turn.schema && file ? holdAnswer(sessionId, {
      schema: turn.schema, submitted: answer !== undefined, value: answer?.value, saveAnswer: value => file.update({ answer: { value } }),
    }) : ignore;
    const bound = isPool(turn.runId) && turn.requestId && file?.saved?.sessionId === sessionId;
    const unbind = bound && poolMailbox?.bind(sessionId, turn, outbox) || ignore;
    signal.addEventListener('abort', unbind, { once: true });
    return () => {
      signal.removeEventListener('abort', unbind);
      unbind();
      release();
    };
  }
  function follow(turn: Turn, receipt: Receipt, abort: AbortController, running: Promise<WorkflowTurnOutcome>, file: File | null, release: () => void) {
    const watch = watchKey(turn.hub, receipt);
    armed.set(watch, abort);
    active.add(abort);
    async function finish() {
      const outcome = await running.catch(error => error instanceof WorkflowAgentStopped ? null : failed(messageOf(error)));
      release();
      if (!outcome || abort.signal.aborted) return;
      await file?.flush();
      const answer = file?.saved?.answer;
      await report(turn, receipt, answer ? { ...outcome, answer } : outcome);
      if (isPool(turn.runId)) await file?.update({ delivered: true });
    }
    void finish().catch(error => logger.warn?.(`[node-self] the result of workflow agent ${receipt.sessionId} could not be kept: ${messageOf(error)}`))
      .finally(() => {
        if (armed.get(watch) === abort) armed.delete(watch);
        active.delete(abort);
      });
  }
  const reserve = trackStart ?? reserveSlot;
  function observations(turn: Turn, session: () => string | undefined) {
    if (!trackStart) return {};
    const coordinator = Boolean(turn.coordinator);
    if (!poolMailbox || !isPool(turn.runId)) return { coordinator };
    let previous: Parameters<typeof poolMailbox.observe>[1] | undefined;
    let checked: { keys: string; parked: boolean } | undefined;
    return {
      coordinator,
      observe(activity: NonNullable<typeof previous>) {
        const id = session();
        if (!id || previous === activity) return;
        previous = activity;
        if (activity === 'active') checked = undefined;
        void poolMailbox.observe(id, activity)?.catch(() => { previous = undefined; });
      },
      async parked(ids: string[]) {
        const id = session();
        const keys = JSON.stringify(ids);
        if (checked?.keys === keys) return checked.parked;
        if (!id) return true;
        const page = await poolMailbox.exchange(id, turn.runId, {}, 'squad.status', turn.requestId).catch(() => null);
        const tasks = squadStatus.safeParse(page).data?.tasks;
        if (!tasks) return true;
        const own = tasks.find(task => task.sessionId === id);
        const parked = ids.length ? ids.every(key => tasks.some(task => task.key === key)) : Boolean(own?.parked) || own?.waitSince === undefined;
        checked = { keys, parked };
        return parked;
      },
    };
  }
  function watch(turn: Turn, receipt: Receipt, file: File | null) {
    if (lifetime.signal.aborted) throw new WorkflowAgentStopped();
    const { sessionId, afterIdleId } = receipt;
    if (isPool(turn.runId) && (file?.saved?.delivered || poolMailbox?.active(sessionId))) return;
    if (armed.has(watchKey(turn.hub, receipt))) return;
    const abort = new AbortController();
    const release = hold(sessionId, turn, file, abort.signal);
    const { runId, directory } = turn;
    follow(turn, receipt, abort, sessions.attach({
      ...observations(turn, () => sessionId), sessionId, afterIdleId, runId, directory, signal: abort.signal,
    }), file, release);
  }
  function prompt(file: File, run: (onPrompt: (afterIdleId: string | null) => Promise<void>) => Promise<WorkflowTurnOutcome>) {
    const { promise, resolve, reject } = Promise.withResolvers<{ afterIdleId: string | null; running: Promise<WorkflowTurnOutcome> }>();
    const running = Promise.resolve().then(() => run(async afterIdleId => {
      await file.update({ admitted: true });
      resolve({ afterIdleId, running });
    }));
    running.then(() => reject(new Error('The machine ended the turn before admitting its prompt')), reject);
    return promise;
  }
  async function admission(request: Admission, caller: HubCaller, key: string, abort: AbortController): Promise<Receipt> {
    const { input } = request;
    const { directory, runId, requestId, agentKey, schema, text, team, coordinator } = input;
    const start = request.action === 'workflow-agent.start' ? request.input : null;
    const { signal } = abort;
    const file = await openMachineWorkflowTurn(dataDir, key);
    const prior = file.saved;
    const turn: Turn = { hub: caller.hub, runId, agentKey, directory, title: start?.title ?? '', schema, requestId, coordinator };
    if (schema && !prior?.sessionId && !await schemaEnabled()) throw new OpenChamberControlError(
      'This machine needs Workflows enabled to accept a workflow agent with a schema answer', 409, { code: 'workflow_schema_unavailable' });
    const check = () => { if (signal.aborted) throw cancelled(); };
    const id = `msg_${key}`;
    let sessionId = 'sessionId' in input ? input.sessionId : prior?.sessionId;
    let slot: SlotReservation | undefined;
    let release: () => void = ignore;
    try {
      if (prior?.sessionId && prior.afterIdleId !== undefined) {
        const receipt = { sessionId: prior.sessionId, afterIdleId: prior.afterIdleId };
        if (prior.admitted || await sessions.hasPrompt(directory, receipt.sessionId, id, receipt.afterIdleId, signal)) {
          if (!prior.admitted) await file.update({ admitted: true });
          check();
          watch(turn, receipt, file);
          return receipt;
        }
      }
      if (start ? start.requireSlot : isPool(runId)) slot = await reserve?.();
      check();
      if (sessionId) slot?.bind(sessionId);
      const beforePrompt = async (afterIdleId: string | null) => {
        if (!sessionId) throw new Error('The workflow prompt has no session');
        if (team && isPool(runId) && syncTeam && !await syncTeam(sessionId, directory, { ...team, owner: runId, hub: caller.hub })) {
          throw new Error('Could not update the worker’s instructions before starting the task');
        }
        if (prior?.afterIdleId === undefined) await file.update({ sessionId, afterIdleId });
        release = hold(sessionId, turn, file, signal);
      };
      const { afterIdleId, running } = await prompt(file, async onPrompt => {
        const common = { ...observations(turn, () => sessionId), directory, runId, requestId, text, signal, onPrompt, admission: { id, afterIdleId: prior?.afterIdleId, beforePrompt } };
        if (!start) return sessions.followUp({ ...common, sessionId: sessionId ?? '' });
        const { title, agent, model, allowTools, readOnly, forkFromSessionId } = start;
        const { outcome } = await sessions.start({
          ...common, title, agent, model, allowTools, readOnly, forkFromSessionId, parentSessionId: null, createId: `ses_${key}`,
          existingForkId: prior?.sessionId, remoteOwner: caller,
          async onSession(created) {
            sessionId = created;
            slot?.bind(created);
            if (prior?.sessionId !== created) await file.update({ sessionId: created });
          },
        });
        return outcome;
      });
      check();
      if (!sessionId) throw new Error('The workflow prompt has no session');
      const receipt = { sessionId, afterIdleId };
      follow(turn, receipt, abort, running, file, () => { release(); slot?.release(); });
      return receipt;
    } catch (error) {
      release();
      slot?.release();
      check();
      if (start || !isSessionNotFound(error)) throw error;
      throw new OpenChamberControlError(goneMessage(sessionId ?? ''), 404, { code: 'workflow_session_gone' });
    }
  }
  function admit(request: Admission, caller: HubCaller) {
    const key = storageKey(caller.hub, request.input.requestId);
    const current = admissions.get(key);
    if (current) return current.ready;
    const abort = new AbortController();
    const ready = admission(request, caller, key, abort).finally(() => admissions.delete(key));
    admissions.set(key, { ready, abort });
    return ready;
  }
  async function attach(input: Attach, { hub }: HubCaller, off: boolean) {
    const { sessionId, afterIdleId, directory, runId, agentKey, schema, requestId, coordinator } = input;
    const receipt = { sessionId, afterIdleId };
    const following = armed.has(watchKey(hub, receipt));
    const gone = !off && await sessions.sessionGone({ directory, sessionId, signal: lifetime.signal });
    const file = requestId ? await openMachineWorkflowTurn(dataDir, storageKey(hub, requestId)) : null;
    const saved = file?.saved;
    if (isPool(runId) && saved && (saved.delivered || saved.sessionId !== sessionId || saved.afterIdleId !== afterIdleId)) return { armed: false };
    if (lifetime.signal.aborted) throw new WorkflowAgentStopped();
    const turn: Turn = { hub, runId, agentKey, directory, title: '', schema, requestId, coordinator };
    if (!gone && !off) {
      if (!following) watch(turn, receipt, file);
      return { armed: true };
    }
    const outcome = failed(gone ? goneMessage(sessionId) : AGENTS_OFF.error);
    await report(turn, receipt, gone && saved?.answer ? { ...outcome, answer: saved.answer } : outcome);
    armed.get(watchKey(hub, receipt))?.abort(WORKFLOW_PARKED);
    return { armed: false };
  }
  return {
    async execute(request, caller, off = false) {
      if (lifetime.signal.aborted) throw new WorkflowAgentStopped();
      const directory = request.input.directory.trim();
      if (isUnderNodesRoot(directory) || isSpaceKey(directory)) {
        throw new OpenChamberControlError(NO_TRANSIT.message, NO_TRANSIT.status, { code: NO_TRANSIT.code });
      }
      const { hub } = caller;
      switch (request.action) {
        case 'workflow-agent.start': return admit(request, caller);
        case 'workflow-agent.follow-up': {
          const { afterIdleId } = await admit(request, caller);
          return { afterIdleId };
        }
        case 'workflow-agent.attach': return attach(request.input, caller, off);
        case 'workflow-agent.interrupt':
          await sessions.interrupt(request.input.directory, request.input.sessionId);
          return { interrupted: true };
        case 'workflow-agent.cancel-admission': {
          const key = storageKey(hub, request.input.requestId);
          admissions.get(key)?.abort.abort();
          const { saved } = await openMachineWorkflowTurn(dataDir, key);
          if (saved?.sessionId && !saved.delivered) await sessions.interrupt(request.input.directory, saved.sessionId);
          return { cancelled: true };
        }
        case 'workflow-agent.usage': {
          const target = { directory: request.input.directory, sessionId: request.input.sessionId };
          const [gone, read] = await Promise.all([
            sessions.sessionGone({ ...target, signal: AbortSignal.timeout(15000) }), sessions.readUsage(target).catch(() => null),
          ]);
          return { gone, read };
        }
        case 'workflow-agent.team-rules': {
          if (!syncTeam) throw new OpenChamberControlError('Team instructions are unavailable', 503);
          const { members, rules } = request.input;
          const updates = await Promise.allSettled(members.map(({ sessionId, owner }) => syncTeam(sessionId, '', { owner, hub, rules })));
          return { updated: updates.filter(item => item.status === 'fulfilled' && item.value).length };
        }
        case 'workflow-agent.pool-notice':
          if (!poolMailbox) throw new OpenChamberControlError('Squad messaging is unavailable', 503);
          await poolMailbox.notice(hub, request.input);
          return { received: true };
        case 'workflow-agent.pool-reply':
          poolMailbox?.answer(hub, request.input);
          return { received: true };
      }
    },
    close() {
      lifetime.abort(WORKFLOW_PARKED);
      for (const { abort } of admissions.values()) abort.abort(WORKFLOW_PARKED);
      for (const abort of active) abort.abort(WORKFLOW_PARKED);
      active.clear();
      armed.clear();
    },
  };
};

const squad = z.object({ action: z.enum([NODE_SQUAD_CAPABILITY, NODE_SQUAD_COORDINATOR, NODE_SQUAD_COORDINATOR_WAIT, NODE_SQUAD_PEERS]), input: machineAgentRequestSchema })
  .refine(({ input }) => (input.action === 'workflow-agent.start' || input.action === 'workflow-agent.follow-up') && isPool(input.input.runId))
  .transform(({ input }) => input);
const incoming = z.union([machineAgentRequestSchema, squad]);
const failure = z.object({
  statusCode: z.number().int().min(400).max(599).optional().catch(() => undefined), code: z.string().optional().catch(() => undefined),
});
export const registerNodeWorkflowAgents: typeof API.registerNodeWorkflowAgents = (app, { hubOf, agentsOff, ...options }) => {
  const agents = createNodeWorkflowAgents(options);
  app.post(MACHINE_AGENT_PATH, express.json({ limit: '1mb' }), async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const caller = await hubOf(req);
      if (!caller) return res.status(403).json({ error: 'Only another OpenChamber that added this one as a machine may do this', code: 'hub_only' });
      const input = incoming.safeParse(req.body).data;
      if (!input) return res.status(400).json({ error: 'The workflow agent request is not valid', code: 'invalid_request' });
      const off = await agentsOff(req) !== false;
      if (off && input.action !== 'workflow-agent.attach') return res.status(403).json(AGENTS_OFF);
      res.json(await agents.execute(input, caller, off));
    } catch (error) {
      const { statusCode = 500, code } = failure.safeParse(error).data ?? {};
      res.status(statusCode).json({ error: messageOf(error) || 'The workflow agent request failed', ...(code && { code }) });
    }
  });
  return agents;
};

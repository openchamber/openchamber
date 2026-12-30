import crypto from 'node:crypto';

import express from 'express';
import { z } from 'zod';

import { capAnswerText } from '../dispatch-results/result-text.js';
import { AGENTS_OFF } from '../nodes/agent-actions.js';
import { NO_TRANSIT } from '../nodes/no-transit.js';
import { isSpaceKey, isUnderNodesRoot } from '../nodes/paths.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { isSessionNotFound } from '../openchamber-sessions/session-metadata-store.js';
import type { Application, Request } from '../shared/http-contracts.js';
import { WORKFLOW_PARKED, WorkflowAgentStopped, type createWorkflowAgentSessions } from '../workflows/agent-session.js';
import type { AnswerSlot, PromptAdmission, WorkflowSchema, WorkflowTurnOutcome } from '../workflows/contracts.js';
import { MACHINE_AGENT_PATH, agentTurnKey, machineAgentRequestSchema } from '../workflows/machine-agents.js';
import { NODE_SQUAD_CAPABILITY, NODE_SQUAD_COORDINATOR, NODE_SQUAD_COORDINATOR_WAIT, NODE_SQUAD_PEERS } from './status.js';
import type { TurnFields } from '../workflows/machine-agents.js';
import type { DispatchOutboxStore, OutboxEntry } from './outbox.js';
import type { HubCaller, ReadAgentsOff } from './routes.js';
import type { PendingStart } from './pending-starts.js';
import { openMachineWorkflowTurn } from './workflow-turn-store.js';
import type { createPoolMailbox } from '../pools/mailbox.js';

const failureFieldsSchema = z.object({ statusCode: z.number().int().min(400).max(599).optional().catch(undefined), code: z.string().optional().catch(undefined) });

type AgentRequest = z.infer<typeof machineAgentRequestSchema>;

interface FailureBody {
  error: string;
  code?: string;
}

type InputOf<Action extends AgentRequest['action']> = Extract<AgentRequest, { action: Action }>['input'];
type AttachInput = InputOf<'workflow-agent.attach'>;
type SessionInput = InputOf<'workflow-agent.usage'>;
type CancellationInput = InputOf<'workflow-agent.cancel-admission'>;
type AdmissionRequest = Extract<AgentRequest, { action: 'workflow-agent.start' | 'workflow-agent.follow-up' }>;
type AdmissionReceipt = { sessionId: string; afterIdleId: string | null };
type TurnFile = Awaited<ReturnType<typeof openMachineWorkflowTurn>>;

type Sessions = Pick<ReturnType<typeof createWorkflowAgentSessions>, 'start' | 'followUp' | 'attach' | 'interrupt' | 'readUsage' | 'sessionGone' | 'hasPrompt'>;

interface Turn {
  peerRequests?: string[];
  coordinator?: boolean | undefined;
  handoff?: boolean | undefined;
  hub: string;
  runId: string;
  agentKey: string;
  directory: string;
  title: string;
  schema: WorkflowSchema | undefined;
  requestId?: string | undefined;
}

export interface NodeWorkflowAgentsOptions {
  syncTeam?: ReturnType<typeof import('../session-knowledge/runtime.js').createSessionKnowledgeRuntime>['syncTeam'];
  poolMailbox?: ReturnType<typeof createPoolMailbox>;
  dataDir: string;
  sessions: Sessions;
  holdAnswer: (sessionId: string, slot: AnswerSlot) => () => void;
  outbox: () => DispatchOutboxStore | null;
  trackStart: () => Promise<PendingStart>;
  schemaEnabled: () => Promise<boolean>;
  now?: () => number;
  logger?: { warn?: (message: string) => void };
}

export const turnEntryId = (hub: string, turn: string) => `msg_${crypto.createHash('sha256').update(`${hub}\n${turn}`).digest('hex').slice(0, 40)}`;

const failure = (error: Error): WorkflowTurnOutcome => ({ state: 'error', text: '', errorMessage: error.message });
const storageKey = (hub: string, requestId: string) => crypto.createHash('sha256').update(JSON.stringify([hub, requestId])).digest('hex');
const cancelledAdmission = () => new OpenChamberControlError('The hub cancelled this workflow admission', 409, { code: 'workflow_admission_cancelled' });

export function createNodeWorkflowAgents({ dataDir, sessions, holdAnswer, outbox, trackStart, schemaEnabled, poolMailbox, syncTeam, now = Date.now, logger = console }: NodeWorkflowAgentsOptions) {
  const armed = new Map<string, AbortController>();
  const controllers = new Set<AbortController>();
  const lifetime = new AbortController();
  const admitting = new Map<string, { ready: Promise<AdmissionReceipt>; controller: AbortController }>();

  const holdSchemaAnswer = (sessionId: string, schema: WorkflowSchema | undefined, file: TurnFile | null) => {
    if (!schema || !file) return () => undefined;
    const answer = file.saved?.answer;
    const slot: AnswerSlot = {
      schema,
      submitted: answer !== undefined,
      value: answer?.value,
      saveAnswer: (value) => file.update({ answer: { value } }),
    };
    return holdAnswer(sessionId, slot);
  };

  const report = async (turn: Turn, sessionId: string, key: string, outcome: WorkflowTurnOutcome) => {
    const store = outbox();
    if (!store) throw new Error('the outbox for other machines is not ready');
    const usage = await sessions.readUsage({ directory: turn.directory, sessionId }).catch(() => null);
    const fields: TurnFields = { turn: key, errorMessage: outcome.errorMessage, usage };
    if (turn.requestId) fields.requestId = turn.requestId;
    if (outcome.idleId) fields.idleId = outcome.idleId;
    if (outcome.context) fields.context = outcome.context;
    if (outcome.leftRunning) fields.leftRunning = outcome.leftRunning;
    if (outcome.answer) fields.answer = outcome.answer;
    const metadata: OutboxEntry['metadata'] = { source: 'openchamber-session', sessionID: sessionId, state: outcome.state, outcome: fields };
    if (turn.title) metadata.title = turn.title;
    await store.write({
      id: turnEntryId(turn.hub, key),
      hub: turn.hub,
      recipient: { kind: 'workflow-agent', runId: turn.runId, agentKey: turn.agentKey },
      sessionId,
      text: capAnswerText(outcome.text, sessionId),
      description: turn.title,
      metadata,
      wake: false,
      at: new Date(now()).toISOString(),
      acked: false,
    });
  };

  const watchKey = (hub: string, sessionId: string, afterIdleId: string | null) => turnEntryId(hub, agentTurnKey(sessionId, afterIdleId));

  const bindTurn = (sessionId: string, turn: Turn, file: TurnFile | null, signal: AbortSignal) => {
    const release = holdSchemaAnswer(sessionId, turn.schema, file);
    const unbind = turn.runId.startsWith('pool_') && turn.requestId && file?.saved?.sessionId === sessionId
      ? poolMailbox?.bind(sessionId, turn, outbox) : undefined;
    if (unbind) signal.addEventListener('abort', unbind, { once: true });
    return () => {
      unbind?.();
      if (unbind) signal.removeEventListener('abort', unbind);
      release();
    };
  };

  const follow = (turn: Turn, { sessionId, afterIdleId }: AdmissionReceipt, controller: AbortController, running: Promise<WorkflowTurnOutcome>, file: TurnFile | null, release: () => void) => {
    const key = agentTurnKey(sessionId, afterIdleId);
    const watch = watchKey(turn.hub, sessionId, afterIdleId);
    armed.set(watch, controller);
    controllers.add(controller);
    void running
      .catch((error: Error) => (error instanceof WorkflowAgentStopped || controller.signal.aborted ? null : failure(error)))
      .then(async (outcome) => {
        release();
        if (!outcome || controller.signal.aborted) return;
        await file?.flush();
        const answer = file?.saved?.answer;
        const answered = answer ? { ...outcome, answer } : outcome;
        await report(turn, sessionId, key, answered);
        if (turn.runId.startsWith('pool_')) await file?.update({ delivered: true });
      })
      .catch((error: Error) => logger.warn?.(`[node-self] the result of workflow agent ${sessionId} could not be kept: ${error.message}`))
      .finally(() => {
        if (armed.get(watch) === controller) armed.delete(watch);
        controllers.delete(controller);
      });
  };

  const controller = () => {
    const created = new AbortController();
    controllers.add(created);
    return created;
  };

  const promptOnce = (file: TurnFile, work: (onPrompt: (afterIdleId: string | null) => Promise<void>) => Promise<WorkflowTurnOutcome>) => new Promise<{ afterIdleId: string | null; running: Promise<WorkflowTurnOutcome> }>((resolve, reject) => {
    let prompted = false;
    const running = Promise.resolve().then(() => work(async (afterIdleId) => {
      await file.update({ admitted: true });
      prompted = true;
      resolve({ afterIdleId, running });
    }));
    void running.then(
      () => { if (!prompted) reject(new Error('The machine ended the turn before admitting its prompt')); },
      (error: Error) => { if (!prompted) reject(error); },
    );
  });

  const observations = (turn: Turn, session: () => string | undefined) => {
    const delivery = { handoff: !!turn.handoff, peerRequests: () => turn.peerRequests ?? [] };
    if (!turn.runId.startsWith('pool_') || !poolMailbox) return delivery;
    let previous: string | undefined;
    let checked: { keys: string; parked: boolean } | undefined;
    return {
      ...delivery,
      observe(activity: 'active' | 'idle' | 'job') {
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
        const status = z.object({ tasks: z.array(z.object({ key: z.string(), sessionId: z.string().optional(), parked: z.string().optional(), waitSince: z.number().optional() })) }).safeParse(page);
        if (!status.success) return true;
        const own = status.data.tasks.find(t => t.sessionId === id);
        checked = { keys, parked: ids.length ? ids.every(key => status.data.tasks.some(t => t.key === key)) : Boolean(own?.parked || own?.waitSince === undefined) };
        return checked.parked;
      },
    };
  };

  const watchTurn = (turn: Turn, receipt: AdmissionReceipt, file: TurnFile | null) => {
    if (lifetime.signal.aborted) throw new WorkflowAgentStopped();
    if (turn.runId.startsWith('pool_') && (file?.saved?.delivered || poolMailbox?.active(receipt.sessionId))) return;
    if (armed.has(watchKey(turn.hub, receipt.sessionId, receipt.afterIdleId))) return;
    const signal = controller();
    const release = bindTurn(receipt.sessionId, turn, file, signal.signal);
    follow(turn, receipt, signal, sessions.attach({ ...receipt, ...observations(turn, () => receipt.sessionId), coordinator: !!turn.coordinator, runId: turn.runId, directory: turn.directory, signal: signal.signal }), file, release);
  };

  const runAdmission = async (request: AdmissionRequest, caller: HubCaller, key: string, signal: AbortController) => {
    const { input } = request;
    const file = await openMachineWorkflowTurn(dataDir, key);
    const prior = file.saved;
    const turn: Turn = {
      hub: caller.hub, runId: input.runId, agentKey: input.agentKey, directory: input.directory, coordinator: input.coordinator, handoff: input.handoff, peerRequests: input.peerRequests ?? [],
      title: request.action === 'workflow-agent.start' ? request.input.title : '', schema: input.schema, requestId: input.requestId,
    };
    const promptId = `msg_${key}`;
    if (!prior?.sessionId && input.schema && !await schemaEnabled()) {
      throw new OpenChamberControlError('This machine needs Workflows enabled to accept a workflow agent with a schema answer', 409, { code: 'workflow_schema_unavailable' });
    }
    const trackPlacement = request.action === 'workflow-agent.start' ? request.input.requireSlot : input.runId.startsWith('pool_');
    let reservation: PendingStart | undefined;
    let sessionId = request.action === 'workflow-agent.follow-up' ? request.input.sessionId : prior?.sessionId;
    let release = () => {};
    try {
      if (prior?.sessionId && prior.afterIdleId !== undefined && (prior.admitted ||
          await sessions.hasPrompt(input.directory, prior.sessionId, promptId, prior.afterIdleId, signal.signal))) {
        if (!prior.admitted) await file.update({ admitted: true });
        if (signal.signal.aborted) throw cancelledAdmission();
        const receipt = { sessionId: prior.sessionId, afterIdleId: prior.afterIdleId };
        watchTurn(turn, receipt, file);
        return receipt;
      }
      if (trackPlacement) reservation = await trackStart();
      if (signal.signal.aborted) throw cancelledAdmission();
      if (sessionId) reservation?.bind(sessionId);
      const admission: PromptAdmission = {
        id: promptId,
        afterIdleId: prior?.afterIdleId,
        beforePrompt: async (afterIdleId) => {
          if (!sessionId) throw new Error('The workflow prompt has no session');
          if (input.team && input.runId.startsWith('pool_') && syncTeam) {
            if (!await syncTeam(sessionId, input.directory, { ...input.team, owner: input.runId, hub: caller.hub })) {
              throw new Error('Could not update the worker’s instructions before starting the task');
            }
          }
          if (prior?.afterIdleId === undefined) await file.update({ sessionId, afterIdleId });
          release = bindTurn(sessionId, turn, file, signal.signal);
        },
      };
      const { afterIdleId, running } = await promptOnce(file, async (onPrompt) => {
        const common = { ...observations(turn, () => sessionId), directory: input.directory, runId: input.runId, coordinator: !!input.coordinator, requestId: input.requestId, text: input.text, signal: signal.signal, admission, onPrompt };
        if (request.action === 'workflow-agent.follow-up') return sessions.followUp({ ...common, sessionId: request.input.sessionId });
        const { outcome } = await sessions.start({
          ...common,
          parentSessionId: null,
          forkFromSessionId: request.input.forkFromSessionId,
          createId: `ses_${key}`,
          existingForkId: prior?.sessionId,
          title: request.input.title,
          agent: request.input.agent,
          model: request.input.model,
          allowTools: request.input.allowTools,
          readOnly: request.input.readOnly,
          remoteOwner: caller,
          onSession: async (id) => {
            sessionId = id;
            reservation?.bind(id);
            if (prior?.sessionId !== id) await file.update({ sessionId: id });
          },
        });
        return outcome;
      });
      if (signal.signal.aborted) throw cancelledAdmission();
      if (!sessionId) throw new Error('The workflow prompt has no session');
      const receipt = { sessionId, afterIdleId };
      follow(turn, receipt, signal, running, file, () => {
        release();
        reservation?.release();
      });
      return receipt;
    } catch (error) {
      release();
      reservation?.release();
      controllers.delete(signal);
      if (signal.signal.aborted) throw cancelledAdmission();
      if (request.action === 'workflow-agent.follow-up' && isSessionNotFound(error)) {
        throw new OpenChamberControlError(`Session ${request.input.sessionId} no longer exists on the machine`, 404, { code: 'workflow_session_gone' });
      }
      throw error;
    }
  };

  const admit = (request: AdmissionRequest, caller: HubCaller) => {
    const key = storageKey(caller.hub, request.input.requestId);
    const pending = admitting.get(key);
    if (pending) return pending.ready;
    const admissionController = new AbortController();
    const ready = runAdmission(request, caller, key, admissionController).finally(() => admitting.delete(key));
    admitting.set(key, { ready, controller: admissionController });
    return ready;
  };

  const attach = async (input: AttachInput, caller: HubCaller, agentsOff: boolean) => {
    const following = armed.has(watchKey(caller.hub, input.sessionId, input.afterIdleId));
    const gone = !agentsOff && await sessions.sessionGone({ directory: input.directory, sessionId: input.sessionId, signal: lifetime.signal });
    const file = input.requestId ? await openMachineWorkflowTurn(dataDir, storageKey(caller.hub, input.requestId)) : null;
    if (input.runId.startsWith('pool_') && file?.saved && (file.saved.delivered ||
        file.saved.sessionId !== input.sessionId || file.saved.afterIdleId !== input.afterIdleId)) return { armed: false };
    const turn: Turn = { hub: caller.hub, runId: input.runId, agentKey: input.agentKey, coordinator: input.coordinator, handoff: input.handoff,
      peerRequests: input.peerRequests ?? [], directory: input.directory, title: '', schema: input.schema, requestId: input.requestId };
    if (lifetime.signal.aborted) throw new WorkflowAgentStopped();
    if (gone || agentsOff) {
      const key = agentTurnKey(input.sessionId, input.afterIdleId);
      const answer = file?.saved?.answer;
      const outcome = failure(new Error(gone ? `Session ${input.sessionId} no longer exists on the machine` : AGENTS_OFF.error));
      if (gone && answer) outcome.answer = answer;
      await report(turn, input.sessionId, key, outcome);
      armed.get(watchKey(caller.hub, input.sessionId, input.afterIdleId))?.abort(WORKFLOW_PARKED);
      return { armed: false };
    }
    if (!following) watchTurn(turn, input, file);
    return { armed: true };
  };

  const interrupt = async (input: SessionInput) => {
    await sessions.interrupt(input.directory, input.sessionId);
    return { interrupted: true };
  };

  const cancelAdmission = async (input: CancellationInput, caller: HubCaller) => {
    const key = storageKey(caller.hub, input.requestId);
    admitting.get(key)?.controller.abort();
    const turn = (await openMachineWorkflowTurn(dataDir, key)).saved;
    if (turn?.sessionId && !turn.delivered) await sessions.interrupt(input.directory, turn.sessionId);
    return { cancelled: true };
  };

  const usage = async (input: SessionInput) => {
    const [gone, read] = await Promise.all([
      sessions.sessionGone({ directory: input.directory, sessionId: input.sessionId, signal: AbortSignal.timeout(15_000) }),
      sessions.readUsage({ directory: input.directory, sessionId: input.sessionId }).catch(() => null),
    ]);
    return { gone, read };
  };

  const execute = async (request: AgentRequest, caller: HubCaller, agentsOff = false): Promise<object> => {
    if (lifetime.signal.aborted) throw new WorkflowAgentStopped();
    const directory = request.input.directory.trim();
    if (isUnderNodesRoot(directory) || isSpaceKey(directory)) {
      throw new OpenChamberControlError(NO_TRANSIT.message, NO_TRANSIT.status, { code: NO_TRANSIT.code });
    }
    switch (request.action) {
      case 'workflow-agent.team-rules': {
        if (!syncTeam) throw new OpenChamberControlError('Team instructions are unavailable', 503);
        const { members, rules } = request.input;
        const results = await Promise.allSettled(members.map(({ sessionId, owner }) =>
          syncTeam(sessionId, '', { owner, hub: caller.hub, rules })));
        return { updated: results.filter(result => result.status === 'fulfilled' && result.value).length };
      }
      case 'workflow-agent.pool-notice':
        if (!poolMailbox) throw new OpenChamberControlError('Squad messaging is unavailable', 503);
        await poolMailbox.notice(caller.hub, request.input);
        return { received: true };
      case 'workflow-agent.pool-reply':
        poolMailbox?.answer(caller.hub, request.input);
        return { received: true };
      case 'workflow-agent.start': return admit(request, caller);
      case 'workflow-agent.follow-up': {
        const { afterIdleId } = await admit(request, caller);
        return { afterIdleId };
      }
      case 'workflow-agent.attach': return attach(request.input, caller, agentsOff);
      case 'workflow-agent.interrupt': return interrupt(request.input);
      case 'workflow-agent.cancel-admission': return cancelAdmission(request.input, caller);
      case 'workflow-agent.usage': return usage(request.input);
    }
  };

  const close = () => {
    lifetime.abort(WORKFLOW_PARKED);
    for (const pending of admitting.values()) pending.controller.abort(WORKFLOW_PARKED);
    for (const each of controllers) each.abort(WORKFLOW_PARKED);
    controllers.clear();
    armed.clear();
  };

  return { execute, close };
}

const squadAdmission = z.object({ action: z.enum([NODE_SQUAD_CAPABILITY, NODE_SQUAD_COORDINATOR, NODE_SQUAD_COORDINATOR_WAIT, NODE_SQUAD_PEERS]), input: machineAgentRequestSchema })
  .refine(({ input }) => (input.action === 'workflow-agent.start' || input.action === 'workflow-agent.follow-up') && input.input.runId.startsWith('pool_'))
  .transform(({ input }) => input);
const incomingRequest = z.union([machineAgentRequestSchema, squadAdmission]);

export function registerNodeWorkflowAgents(app: Application, { hubOf, agentsOff, ...options }: NodeWorkflowAgentsOptions & { hubOf: (req: Request) => Promise<HubCaller | null>; agentsOff: ReadAgentsOff }) {
  const agents = createNodeWorkflowAgents(options);
  app.post(MACHINE_AGENT_PATH, express.json({ limit: '1mb' }), (req, res) => {
    void (async () => {
      res.setHeader('Cache-Control', 'no-store');
      const caller = await hubOf(req);
      if (!caller) {
        res.status(403).json({ error: 'Only another OpenChamber that added this one as a machine may do this', code: 'hub_only' });
        return;
      }
      const request = incomingRequest.safeParse(req.body);
      if (!request.success) {
        res.status(400).json({ error: 'The workflow agent request is not valid', code: 'invalid_request' });
        return;
      }
      const off = await agentsOff(req) !== false;
      if (off && request.data.action !== 'workflow-agent.attach') {
        res.status(403).json(AGENTS_OFF);
        return;
      }
      res.json(await agents.execute(request.data, caller, off));
    })().catch((error: Error) => {
      const fields = failureFieldsSchema.safeParse(error).data ?? {};
      const body: FailureBody = { error: error.message || 'The workflow agent request failed' };
      if (fields.code) body.code = fields.code;
      res.status(fields.statusCode ?? 500).json(body);
    });
  });
  return agents;
}

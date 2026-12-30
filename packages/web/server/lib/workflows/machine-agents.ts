import { z } from 'zod';
import { contextLine } from '../dispatch-results/context.js';

import { rejectAutomaticTarget } from '../nodes/agent-target.js';
import type { WorkTarget } from '../nodes/delegation.js';
import { failureCode } from '../nodes/errors.js';
import { parseNodeKey } from '../nodes/paths.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { reply, workerNotice } from '../pools/mailbox.js';
import type { JsonValue } from '../shared/json-values.js';
import { WORKFLOW_PARKED, WorkflowAgentStopped } from './agent-session.js';
import { isWorkflowSchema } from './contracts.js';
import type { AgentPlacement, TurnAddress, WorkflowAgentSessions, WorkflowSchema, WorkflowTurnOutcome } from './contracts.js';

export const MACHINE_AGENT_PATH = '/api/openchamber/node/workflow-agent';
export const REARM_MS = 60_000;
export const MACHINE_RETRY_MS = 10_000;

const idSchema = z.string().min(1).max(200);
const addressSchema = z.object({ runId: idSchema, agentKey: idSchema, directory: z.string().min(1), schema: z.custom<WorkflowSchema>(isWorkflowSchema).optional(),
  handoff: z.boolean().optional(), peerRequests: z.array(idSchema).optional() });
const sessionTargetSchema = z.object({ directory: z.string().min(1), sessionId: idSchema });
const admissionSchema = addressSchema.extend({
  coordinator: z.boolean().optional(),
  requestId: idSchema, team: z.object({ authority: z.string(), rules: z.string().optional() }).optional(),
});

export const machineAgentRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('workflow-agent.team-rules'), input: z.object({
    directory: z.literal(''), rules: z.string(), members: z.array(z.object({ sessionId: idSchema, owner: idSchema })).min(1).max(100),
  }) }),
  z.object({ action: z.literal('workflow-agent.pool-reply'), input: reply }),
  z.object({ action: z.literal('workflow-agent.pool-notice'), input: workerNotice }),
  z.object({
    action: z.literal('workflow-agent.start'),
    input: admissionSchema.extend({
      title: z.string().max(200),
      agent: z.string().optional(),
      model: z.string().optional(),
      allowTools: z.array(z.string()).max(20).default([]),
      readOnly: z.boolean().default(false),
      text: z.string(),
      forkFromSessionId: idSchema.nullable().default(null),
      requireSlot: z.boolean().default(false),
    }),
  }),
  z.object({ action: z.literal('workflow-agent.follow-up'), input: admissionSchema.extend({ sessionId: idSchema, text: z.string() }) }),
  z.object({ action: z.literal('workflow-agent.attach'), input: addressSchema.extend({ coordinator: z.boolean().optional(), requestId: idSchema.optional(), sessionId: idSchema, afterIdleId: z.string().nullable() }) }),
  z.object({ action: z.literal('workflow-agent.interrupt'), input: sessionTargetSchema }),
  z.object({ action: z.literal('workflow-agent.cancel-admission'), input: z.object({ directory: z.string().min(1), requestId: idSchema }) }),
  z.object({ action: z.literal('workflow-agent.usage'), input: sessionTargetSchema }),
]);

export type MachineAgentRequest = z.input<typeof machineAgentRequestSchema>;
type MachineStartInput = Extract<MachineAgentRequest, { action: 'workflow-agent.start' }>['input'];

export interface MachineAgentPort {
  candidates: (input: { target: WorkTarget; directory: string; model: string | null; squad?: boolean; coordinator?: boolean }) => Promise<Iterable<AgentPlacement | null>>;
  requireCoordinator?: (node: string) => Promise<void>;
  call: (nodeId: string, request: MachineAgentRequest) => Promise<JsonValue>;
  drain: (nodeId: string) => void;
}

const turnUsageSchema = z.object({
  model: z.string().nullable(),
  usage: z.object({ cost: z.number(), input: z.number(), output: z.number(), reasoning: z.number(), cacheRead: z.number(), cacheWrite: z.number() }),
}).nullable();

export const turnFieldsSchema = z.object({
  turn: z.string().min(1),
  idleId: idSchema.optional(),
  context: contextLine,
  leftRunning: z.array(z.string()).optional(),
  requestId: idSchema.optional(),
  errorMessage: z.string(),
  answer: z.object({ value: z.unknown() }).optional(),
  usage: turnUsageSchema,
});

export type TurnFields = z.infer<typeof turnFieldsSchema>;

export const agentTurnKey = (sessionId: string, afterIdleId: string | null) => `${sessionId}:${afterIdleId ?? ''}`;

const startedSchema = z.object({ sessionId: z.string().min(1), afterIdleId: z.string().nullable() });
const promptedSchema = z.object({ afterIdleId: z.string().nullable() });
const usageAnswerSchema = z.object({ gone: z.boolean(), read: turnUsageSchema });
const ADMISSION_REFUSALS = new Set([
  'squad_update_required', 'squad_status_unavailable',
  'no_free_slot', 'workflow_schema_unavailable', 'invalid_workflow_model', 'invalid_request', 'no_transit',
  'hub_only', 'node_refused', 'node_removed', 'refused_by_policy', 'enterprise_mode', 'agents_off', 'workflow_session_gone',
]);

const addressOf = ({ runId, agentKey, schema, handoff, coordinator, peerRequests }: TurnAddress, directory: string) => {
  if (!runId || !agentKey) throw new Error('An agent on another machine needs its run and key');
  const requests = coordinator && peerRequests?.();
  return { runId, agentKey, directory, ...(schema && { schema }), ...(handoff && { handoff }),
    ...(coordinator && { coordinator }), ...(requests && requests.length && { peerRequests: requests }) };
};

const admissionIdOf = (input: { requestId?: string | undefined }) => {
  if (!input.requestId) throw new Error('A prompt on another machine needs a request ID');
  return input.requestId;
};

const pause = (ms: number, signal: AbortSignal) => new Promise<void>((resolve) => {
  if (signal.aborted) return resolve();
  const done = () => {
    clearTimeout(timer);
    signal.removeEventListener('abort', done);
    resolve();
  };
  const timer = setTimeout(done, ms);
  timer.unref?.();
  signal.addEventListener('abort', done, { once: true });
});

export function createWorkflowAgentRouter({ local, machines, rearmMs = REARM_MS, retryMs = MACHINE_RETRY_MS }: {
  local: WorkflowAgentSessions;
  machines: () => MachineAgentPort | null;
  rearmMs?: number;
  retryMs?: number;
}): WorkflowAgentSessions {
  const waiters = new Map<string, Set<() => void>>();

  const portOf = () => {
    const port = machines();
    if (!port) throw new Error('Other machines are not available on this server');
    return port;
  };

  const callUntilAbort = async (nodeId: string, request: MachineAgentRequest, signal: AbortSignal) => {
    const port = portOf();
    let abort = () => {};
    const stopped = new Promise<never>((_resolve, reject) => {
      abort = () => reject(new WorkflowAgentStopped());
      signal.addEventListener('abort', abort, { once: true });
    });
    try {
      return await Promise.race([port.call(nodeId, request), stopped]);
    } finally {
      signal.removeEventListener('abort', abort);
    }
  };

  const cancelAdmission = (nodeId: string, { directory, requestId }: { directory: string; requestId: string }) => {
    void portOf().call(nodeId, { action: 'workflow-agent.cancel-admission', input: { directory, requestId } }).catch((error: Error) => {
      console.warn(`[workflows] could not cancel workflow request ${requestId} on machine ${nodeId}:`, error.message);
    });
  };

  const admit = async <Receipt,>(nodeId: string, request: Extract<MachineAgentRequest, { action: 'workflow-agent.start' | 'workflow-agent.follow-up' }>, signal: AbortSignal, schema: z.ZodType<Receipt>) => {
    const stopped = () => {
      if (signal.reason !== WORKFLOW_PARKED) cancelAdmission(nodeId, request.input);
      return new WorkflowAgentStopped();
    };
    for (;;) {
      if (signal.aborted) throw stopped();
      try {
        const result = schema.safeParse(await callUntilAbort(nodeId, request, signal));
        if (result.success) return result.data;
      } catch (error) {
        if (signal.aborted) throw stopped();
        const code = failureCode(error);
        const retryLegacyFollowUp = code === 'no_free_slot' && request.action === 'workflow-agent.follow-up' && request.input.runId.startsWith('pool_');
        if (!retryLegacyFollowUp && error instanceof OpenChamberControlError && code && ADMISSION_REFUSALS.has(code)) throw error;
      }
      await pause(retryMs, signal);
    }
  };

  const takeTurn = (nodeId: string, turn: string) => {
    for (const wake of waiters.get(`${nodeId}:${turn}`) ?? []) wake();
  };

  const nextWake = (turn: string, signal: AbortSignal) => new Promise<boolean>((resolve) => {
    const set = waiters.get(turn) ?? new Set<() => void>();
    const finish = (woke: boolean) => () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      set.delete(onWake);
      if (set.size === 0) waiters.delete(turn);
      resolve(woke);
    };
    const onWake = finish(true);
    const onAbort = finish(false);
    const timer = setTimeout(finish(false), rearmMs);
    timer.unref?.();
    set.add(onWake);
    waiters.set(turn, set);
    signal.addEventListener('abort', onAbort, { once: true });
  });

  const waitTurn = async (nodeId: string, turn: string, rearm: () => Promise<JsonValue>, signal: AbortSignal, readDelivered: () => WorkflowTurnOutcome | undefined) => {
    const key = `${nodeId}:${turn}`;
    for (;;) {
      if (signal.aborted) throw new WorkflowAgentStopped();
      const ready = readDelivered();
      if (ready) return ready;
      if (await nextWake(key, signal) || signal.aborted) continue;
      await rearm().catch(() => undefined);
      machines()?.drain(nodeId);
    }
  };

  const onMachine = (directory: string) => {
    const key = parseNodeKey(directory);
    return key ? { nodeId: key.nodeId, path: key.path } : null;
  };

  type StartInput = Parameters<WorkflowAgentSessions['start']>[0];

  const startOn = async (nodeId: string, path: string, input: StartInput) => {
    const address = addressOf(input, path);
    const requestId = admissionIdOf(input);
    const request: MachineStartInput = {
      ...address,
      requestId,
      title: input.title,
      allowTools: input.allowTools ?? [],
      readOnly: input.readOnly === true,
      text: input.text,
      forkFromSessionId: input.forkFromSessionId ?? null,
      requireSlot: true,
    };
    if (input.agent) request.agent = input.agent;
    if (input.coordinator) request.coordinator = true;
    if (input.admission?.team) request.team = input.admission.team;
    if (input.model) request.model = input.model;
    const started = await admit(nodeId, { action: 'workflow-agent.start', input: request }, input.signal, startedSchema);
    await input.onSession(started.sessionId);
    await input.onPrompt?.(started.afterIdleId);
    machines()?.drain(nodeId);
    const rearm = () => portOf().call(nodeId, { action: 'workflow-agent.attach', input: { ...address, requestId, sessionId: started.sessionId, afterIdleId: started.afterIdleId } });
    const { sessionId, afterIdleId } = started;
    return { sessionId, outcome: await waitTurn(nodeId, agentTurnKey(sessionId, afterIdleId), rearm, input.signal, () => input.readDelivered?.(sessionId, afterIdleId)) };
  };

  const withPermit = async <Result,>(input: StartInput, nodeId: string | null, start: () => Promise<Result>) => {
    const release = await input.acquireTarget?.(nodeId);
    try {
      return await start();
    } finally {
      release?.();
    }
  };

  const placeAndStart = async (target: WorkTarget, input: StartInput) => {
    let previous = input.placement;
    let hasPlacement = previous !== undefined;
    for (;;) {
      if (input.signal.aborted) throw new WorkflowAgentStopped();
      const candidates = previous ? [previous] : await portOf().candidates({
        ...(input.coordinator && { coordinator: true }),
        target, directory: input.directory, model: input.model ?? null, squad: input.runId?.startsWith('pool_') === true,
      });
      const retryPlacement = previous !== undefined;
      previous = undefined;
      for (const placement of candidates) {
        if (!placement) return await withPermit(input, null, async () => {
          if (hasPlacement) await input.onPlaced?.(undefined);
          return local.start(input);
        });
        const machine = onMachine(placement.directory);
        if (!machine) continue;
        try {
          return await withPermit(input, machine.nodeId, async () => {
            await input.onPlaced?.(placement);
            hasPlacement = true;
            return startOn(machine.nodeId, machine.path, input);
          });
        } catch (error) {
          if (failureCode(error) !== 'no_free_slot') throw error;
        }
      }
      if (!retryPlacement) await pause(retryMs, input.signal);
    }
  };

  const start: WorkflowAgentSessions['start'] = async (input) => {
    rejectAutomaticTarget(input.target, ' Change target in the workflow agent() call.');
    const machine = onMachine(input.directory);
    if (machine) {
      for (;;) {
        try {
          return await withPermit(input, machine.nodeId, () => startOn(machine.nodeId, machine.path, input));
        } catch (error) {
          if (failureCode(error) !== 'no_free_slot' || input.signal.aborted) throw error;
          await pause(retryMs, input.signal);
        }
      }
    }
    if (!input.target || input.target.kind === 'local') return local.start(input);
    return placeAndStart(input.target, input);
  };

  const followUp: WorkflowAgentSessions['followUp'] = async (input) => {
    const machine = onMachine(input.directory);
    if (!machine) return local.followUp(input);
    const address = { ...addressOf(input, machine.path), requestId: admissionIdOf(input), sessionId: input.sessionId };
    const prompted = await admit(machine.nodeId, { action: 'workflow-agent.follow-up', input: {
      ...address, text: input.text, team: input.admission?.team, ...(input.coordinator && { coordinator: true }),
    } }, input.signal, promptedSchema);
    await input.onPrompt?.(prompted.afterIdleId);
    machines()?.drain(machine.nodeId);
    const rearm = () => portOf().call(machine.nodeId, { action: 'workflow-agent.attach', input: { ...address, afterIdleId: prompted.afterIdleId } });
    return waitTurn(machine.nodeId, agentTurnKey(input.sessionId, prompted.afterIdleId), rearm, input.signal, () => input.readDelivered?.(input.sessionId, prompted.afterIdleId));
  };

  const attach: WorkflowAgentSessions['attach'] = async (input) => {
    const machine = onMachine(input.directory);
    if (!machine) return local.attach(input);
    const address = addressOf(input, machine.path);
    const rearm = () => portOf().call(machine.nodeId, { action: 'workflow-agent.attach', input: { ...address, ...(input.coordinator && { coordinator: true }), requestId: input.requestId, sessionId: input.sessionId, afterIdleId: input.afterIdleId } });
    await rearm().catch(() => undefined);
    machines()?.drain(machine.nodeId);
    return waitTurn(machine.nodeId, agentTurnKey(input.sessionId, input.afterIdleId), rearm, input.signal, () => input.readDelivered?.(input.sessionId, input.afterIdleId));
  };

  const interrupt: WorkflowAgentSessions['interrupt'] = async (directory, sessionId) => {
    const machine = onMachine(directory);
    if (!machine) return local.interrupt(directory, sessionId);
    try {
      await portOf().call(machine.nodeId, { action: 'workflow-agent.interrupt', input: { directory: machine.path, sessionId } });
    } catch (error) {
      console.warn(`[workflows] could not interrupt agent session ${sessionId} on machine ${machine.nodeId}:`, error instanceof Error ? error.message : error);
    }
  };

  const askUsage = async (directory: string, sessionId: string) => {
    const machine = onMachine(directory);
    if (!machine) return null;
    return usageAnswerSchema.parse(await portOf().call(machine.nodeId, { action: 'workflow-agent.usage', input: { directory: machine.path, sessionId } }));
  };

  const readUsage: WorkflowAgentSessions['readUsage'] = async (input) => {
    if (!onMachine(input.directory)) return local.readUsage(input);
    return (await askUsage(input.directory, input.sessionId))?.read ?? null;
  };

  const sessionGone: WorkflowAgentSessions['sessionGone'] = async (input) => {
    if (!onMachine(input.directory)) return local.sessionGone(input);
    return (await askUsage(input.directory, input.sessionId).catch(() => null))?.gone === true;
  };

  return { ...local, start, followUp, attach, interrupt, readUsage, sessionGone, takeTurn };
}

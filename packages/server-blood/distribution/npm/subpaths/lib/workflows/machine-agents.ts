import { z } from 'zod';
import { binding } from '../../native.js';
import { WorkflowAgentStopped } from '../../workflow-stopped.js';
import { failureCode } from '../nodes/errors.js';
import { parseNodeKey } from '../nodes/paths.js';
import { rejectAutomaticTarget } from '../nodes/agent-target.js';
import type { WorkTarget } from '../nodes/delegation.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import type { JsonValue } from '../shared/json-values.js';
import { reply, workerNotice } from '../pools/mailbox.js';
import { WORKFLOW_PARKED } from './agent-session.js';
import { isWorkflowSchema } from './contracts.js';
import type * as API from '../../../contracts/lib/workflows/machine-agents.js';
import type { TurnAddress, WorkflowAgentSessions, WorkflowSchema, WorkflowTurnOutcome } from '../../../contracts/lib/workflows/contracts.js';

export { MACHINE_AGENT_PATH, turnFieldsSchema } from '../../machine-turn.js';
export type { MachineAgentPort, MachineAgentRequest, MachinePlacementPort, TurnFields } from '../../../contracts/lib/workflows/machine-agents.js';
export const REARM_MS: typeof API.REARM_MS = 60_000;
export const SLOT_RETRY_MS: typeof API.SLOT_RETRY_MS = 10_000;
export const MACHINE_RETRY_MS: typeof API.MACHINE_RETRY_MS = 10_000;

const id = z.string().min(1).max(200);
const place = z.string().min(1);
const session = z.object({ directory: place, sessionId: id });
const address = z.object({ runId: id, agentKey: id, directory: place, schema: z.custom<WorkflowSchema>(isWorkflowSchema).optional() });
const coordinator = z.boolean().optional();
const admission = address.extend({ coordinator, requestId: id, team: z.object({ authority: z.string(), rules: z.string().optional() }).optional() });

export const machineAgentRequestSchema: typeof API.machineAgentRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('workflow-agent.team-rules'), input: z.object({
    directory: z.literal(''), rules: z.string(), members: z.array(z.object({ sessionId: id, owner: id })).min(1).max(100),
  }) }),
  z.object({ action: z.literal('workflow-agent.pool-reply'), input: reply }),
  z.object({ action: z.literal('workflow-agent.pool-notice'), input: workerNotice }),
  z.object({ action: z.literal('workflow-agent.start'), input: admission.extend({
    title: z.string().max(200),
    agent: z.string().optional(),
    model: z.string().optional(),
    allowTools: z.array(z.string()).max(20).default([]),
    readOnly: z.boolean().default(false),
    text: z.string(),
    forkFromSessionId: id.nullable().default(null),
    requireSlot: z.boolean().default(false),
  }) }),
  z.object({ action: z.literal('workflow-agent.follow-up'), input: admission.extend({ sessionId: id, text: z.string() }) }),
  z.object({ action: z.literal('workflow-agent.attach'), input: address.extend({ coordinator, requestId: id.optional(), sessionId: id, afterIdleId: z.string().nullable() }) }),
  z.object({ action: z.literal('workflow-agent.interrupt'), input: session }),
  z.object({ action: z.literal('workflow-agent.cancel-admission'), input: z.object({ directory: place, requestId: id }) }),
  z.object({ action: z.literal('workflow-agent.usage'), input: session }),
]);

type Request = API.MachineAgentRequest;
type Admission = Extract<Request, { action: 'workflow-agent.start' | 'workflow-agent.follow-up' }>;
type StartRequest = Extract<Request, { action: 'workflow-agent.start' }>['input'];
type Address = { runId: string; agentKey: string; directory: string; schema?: WorkflowSchema };
type Input<Name extends 'start' | 'followUp' | 'attach'> = Parameters<WorkflowAgentSessions[Name]>[0];

const measure = z.number();
const usageAnswer = z.object({ gone: z.boolean(), read: z.object({
  model: z.string().nullable(),
  usage: z.object({ cost: measure, input: measure, output: measure, reasoning: measure, cacheRead: measure, cacheWrite: measure }),
}).nullable() });
const prompted = z.object({ afterIdleId: z.string().nullable() });
const started = prompted.extend({ sessionId: z.string().min(1) });
const refused = binding<(code: string | null, waitsForSlot: boolean) => boolean>('workflowRun.machineRefused');
const startRequest = binding<(input: Input<'start'>, address: Address, requestId: string) => StartRequest>('workflowRun.machineStart');

export const agentTurnKey: typeof API.agentTurnKey = (sessionId, afterIdleId) => `${sessionId}:${afterIdleId ?? ''}`;

function addressOf({ runId, agentKey, schema }: Pick<Input<'attach'>, 'runId' | 'agentKey' | 'schema'>, directory: string): Address {
  if (!runId || !agentKey) throw new Error('An agent on another machine needs its run and key');
  return { runId, agentKey, directory, ...(schema && { schema }) };
}
function requestIdOf({ requestId }: { requestId?: string | undefined }) {
  if (!requestId) throw new Error('A prompt on another machine needs a request ID');
  return requestId;
}
const onMachine = (directory: string) => parseNodeKey(directory);

const coordinating = ({ coordinator }: TurnAddress) => coordinator ? { coordinator: true } : {};

export const createWorkflowAgentRouter: typeof API.createWorkflowAgentRouter = ({ local, machines, rearmMs = REARM_MS, retryMs, slotRetryMs = retryMs ?? SLOT_RETRY_MS }) => {
  const waiters = new Map<string, Set<() => void>>();
  const portOf = () => {
    const port = machines();
    if (!port) throw new Error('Other machines are not available on this server');
    return port;
  };

  const wait = (ms: number, signal: AbortSignal, subscribe?: (wake: () => void) => () => void) => new Promise<boolean>(resolve => {
    let unsubscribe = () => {};
    const finish = (woke: boolean) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', aborted);
      unsubscribe();
      resolve(woke);
    };
    const aborted = () => finish(false);
    const timer = setTimeout(finish, ms, false);
    timer.unref?.();
    if (subscribe) unsubscribe = subscribe(() => finish(true));
    if (signal.aborted) return aborted();
    signal.addEventListener('abort', aborted, { once: true });
  });
  const retryLater = (signal: AbortSignal) => wait(slotRetryMs, signal);

  async function callUntilAbort(nodeId: string, request: Request, signal: AbortSignal) {
    const port = portOf();
    let abort = () => {};
    const stopped = new Promise<never>((_, reject) => {
      abort = () => reject(new WorkflowAgentStopped());
      signal.addEventListener('abort', abort, { once: true });
    });
    try {
      return await Promise.race([port.call(nodeId, request), stopped]);
    } finally {
      signal.removeEventListener('abort', abort);
    }
  }

  async function admit<Receipt>(nodeId: string, request: Admission, signal: AbortSignal, schema: z.ZodType<Receipt>) {
    const { directory, requestId, runId } = request.input;
    const stopped = () => {
      if (signal.reason !== WORKFLOW_PARKED) {
        void portOf().call(nodeId, { action: 'workflow-agent.cancel-admission', input: { directory, requestId } }).catch((error: Error) => {
          console.warn(`[workflows] could not cancel workflow request ${requestId} on machine ${nodeId}:`, error.message);
        });
      }
      return new WorkflowAgentStopped();
    };
    const waitsForSlot = request.action === 'workflow-agent.follow-up' && runId.startsWith('pool_');
    for (;;) {
      if (signal.aborted) throw stopped();
      try {
        const { data } = schema.safeParse(await callUntilAbort(nodeId, request, signal));
        if (data !== undefined) return data;
      } catch (error) {
        if (signal.aborted) throw stopped();
        if (error instanceof OpenChamberControlError && refused(failureCode(error), waitsForSlot)) throw error;
      }
      await retryLater(signal);
    }
  }

  async function waitTurn(nodeId: string, input: Pick<Input<'attach'>, 'signal' | 'readDelivered'>, sessionId: string, afterIdleId: string | null,
    rearm: () => Promise<JsonValue>): Promise<WorkflowTurnOutcome> {
    const { signal } = input;
    const key = `${nodeId}:${agentTurnKey(sessionId, afterIdleId)}`;
    const subscribe = (wake: () => void) => {
      const set = waiters.get(key) ?? new Set();
      waiters.set(key, set.add(wake));
      return () => {
        set.delete(wake);
        if (!set.size) waiters.delete(key);
      };
    };
    for (;;) {
      if (signal.aborted) throw new WorkflowAgentStopped();
      const ready = input.readDelivered?.(sessionId, afterIdleId);
      if (ready) return ready;
      if (await wait(rearmMs, signal, subscribe) || signal.aborted) continue;
      await rearm().catch(() => undefined);
      machines()?.drain(nodeId);
    }
  }

  async function startOn(nodeId: string, path: string, input: Input<'start'>) {
    const target = addressOf(input, path);
    const requestId = requestIdOf(input);
    const request = startRequest(input, target, requestId);
    const { sessionId, afterIdleId } = await admit(nodeId, { action: 'workflow-agent.start', input: request }, input.signal, started);
    await input.onSession(sessionId);
    await input.onPrompt?.(afterIdleId);
    machines()?.drain(nodeId);
    const outcome = await waitTurn(nodeId, input, sessionId, afterIdleId, async () =>
      portOf().call(nodeId, { action: 'workflow-agent.attach', input: { ...target, requestId, sessionId, afterIdleId } }));
    return { sessionId, outcome };
  }

  async function withPermit<Result>(input: Input<'start'>, nodeId: string | null, run: () => Promise<Result>) {
    const release = await input.acquireTarget?.(nodeId);
    try { return await run(); } finally { release?.(); }
  }

  async function placeAndStart(target: WorkTarget, input: Input<'start'>) {
    const { signal } = input;
    let previous = input.placement;
    let placed = previous !== undefined;
    for (;;) {
      if (signal.aborted) throw new WorkflowAgentStopped();
      const retry = previous !== undefined;
      const candidates = previous ? [previous] : await portOf().candidates({
        ...coordinating(input),
        target, directory: input.directory, model: input.model ?? null, squad: input.runId?.startsWith('pool_') === true,
      });
      previous = undefined;
      let incompatible: OpenChamberControlError | undefined;
      let busy = false;
      for (const placement of candidates) {
        if (!placement) return await withPermit(input, null, async () => {
          if (placed) await input.onPlaced?.(undefined);
          return local.start(input);
        });
        const machine = onMachine(placement.directory);
        if (!machine) continue;
        try {
          return await withPermit(input, machine.nodeId, async () => {
            await input.onPlaced?.(placement);
            placed = true;
            return startOn(machine.nodeId, machine.path, input);
          });
        } catch (error) {
          if (!retry && target.kind === 'auto' && error instanceof OpenChamberControlError
            && (error.code === 'squad_update_required' || error.code === 'squad_status_unavailable')) incompatible = error;
          else if (failureCode(error) === 'no_free_slot') busy = true;
          else throw error;
        }
      }
      if (incompatible && !busy) throw incompatible;
      if (!retry) await retryLater(signal);
    }
  }

  async function askUsage(directory: string, sessionId: string) {
    const machine = onMachine(directory);
    if (!machine) return null;
    return usageAnswer.parse(await portOf().call(machine.nodeId, { action: 'workflow-agent.usage', input: { directory: machine.path, sessionId } }));
  }

  return {
    ...local,
    async start(input) {
      if (machines()?.requireCoordinator) rejectAutomaticTarget(input.target, ' Change target in the workflow agent() call.');
      const machine = onMachine(input.directory);
      if (!machine) return !input.target || input.target.kind === 'local' ? local.start(input) : placeAndStart(input.target, input);
      for (;;) {
        try {
          return await withPermit(input, machine.nodeId, () => startOn(machine.nodeId, machine.path, input));
        } catch (error) {
          if (failureCode(error) !== 'no_free_slot' || input.signal.aborted) throw error;
          await retryLater(input.signal);
        }
      }
    },
    async followUp(input) {
      const machine = onMachine(input.directory);
      if (!machine) return local.followUp(input);
      const { nodeId, path } = machine;
      const target = { ...addressOf(input, path), requestId: requestIdOf(input), sessionId: input.sessionId };
      const { afterIdleId } = await admit(nodeId, { action: 'workflow-agent.follow-up', input: { ...target, text: input.text, team: input.admission?.team, ...coordinating(input) } },
        input.signal, prompted);
      await input.onPrompt?.(afterIdleId);
      machines()?.drain(nodeId);
      return waitTurn(nodeId, input, input.sessionId, afterIdleId, async () =>
        portOf().call(nodeId, { action: 'workflow-agent.attach', input: { ...target, afterIdleId } }));
    },
    async attach(input) {
      const machine = onMachine(input.directory);
      if (!machine) return local.attach(input);
      const { sessionId, afterIdleId, requestId } = input;
      const target = { ...addressOf(input, machine.path), ...coordinating(input), requestId, sessionId, afterIdleId };
      const rearm = async () => portOf().call(machine.nodeId, { action: 'workflow-agent.attach', input: target });
      await rearm().catch(() => undefined);
      machines()?.drain(machine.nodeId);
      return waitTurn(machine.nodeId, input, sessionId, afterIdleId, rearm);
    },
    async interrupt(directory, sessionId) {
      const machine = onMachine(directory);
      if (!machine) return local.interrupt(directory, sessionId);
      try {
        await portOf().call(machine.nodeId, { action: 'workflow-agent.interrupt', input: { directory: machine.path, sessionId } });
      } catch (error) {
        console.warn(`[workflows] could not interrupt agent session ${sessionId} on machine ${machine.nodeId}:`, error instanceof Error ? error.message : error);
      }
    },
    async readUsage(input) {
      return onMachine(input.directory) ? (await askUsage(input.directory, input.sessionId))?.read ?? null : local.readUsage(input);
    },
    async sessionGone(input) {
      if (!onMachine(input.directory)) return local.sessionGone(input);
      return (await askUsage(input.directory, input.sessionId).catch(() => null))?.gone === true;
    },
    takeTurn(nodeId, turn) {
      for (const wake of [...waiters.get(`${nodeId}:${turn}`) ?? []]) wake();
    },
  };
};

import { parseNodeKey } from '../../nodes/paths.js';
import { WORKFLOW_ANSWER_TOOL } from '../../openchamber-control/actions.js';
import { agentCallKey, agentDirectory, agentTurnRequestId, publishCallName, readAgentOptions, resolveForkSource } from '../agent-call.js';
import { WorkflowAgentStopped } from '../agent-session.js';
import type { AgentOptions, AnswerSlot, Execution, WorkflowRuntimeOptions, WorkflowSchema, WorkflowTurnOutcome } from '../contracts.js';
import { agentTurnKey } from '../machine-agents.js';
import { findSchemaContradiction, parseJsonAnswer, validateJsonSchema } from '../json-schema.js';
import type { WorkflowAgentCall } from '../sandbox.js';
import type { WorkflowAgent, WorkflowRun } from '../store.js';
import { truncate } from './report.js';

const SCHEMA_ATTEMPTS = 3;
const STORED_PROMPT_LIMIT = 20_000;

const schemaInstruction = (schema: WorkflowSchema) => [
  '',
  `Your answer is a JSON value matching the JSON Schema below. Hand it over with the ${WORKFLOW_ANSWER_TOOL} tool: pass the value itself as answer, as a JSON object, not as text${schema.type === 'object' ? '' : ' (this schema is not an object, so pass { "value": <your value> })'}. It checks the value at once and says what to fix; call it again until it is accepted, then end your turn. If you do not have that tool, end your turn with only the JSON value and no text around it.`,
  '```json',
  JSON.stringify(schema, null, 2),
  '```',
].join('\n');

interface AgentRunnerOptions {
  agentSessions: WorkflowRuntimeOptions['agentSessions'];
  answerSlots: Map<string, AnswerSlot>;
  persist: (run: WorkflowRun, options?: { immediate?: boolean }) => Promise<void>;
  announce: (run: WorkflowRun) => void;
  log: (run: WorkflowRun, message: string) => void;
  now: () => number;
  maxAgentsPerRun: number;
}

interface Work {
  prompt: string;
  options: AgentOptions;
  forkFromSessionId: string | null;
  counted: boolean;
  reattach: boolean;
}

export const createAgentRunner = ({ agentSessions, answerSlots, persist, announce, log, now, maxAgentsPerRun }: AgentRunnerOptions) => {
  const budgetWaiters = new WeakMap<WorkflowRun, Set<() => void>>();
  const notifyBudget = (run: WorkflowRun) => {
    for (const wake of budgetWaiters.get(run) ?? []) wake();
  };
  const releaseStart = (run: WorkflowRun, record: WorkflowAgent) => {
    if (!record.startPending) return;
    delete record.startPending;
    notifyBudget(run);
  };

  const reserveStart = async (run: WorkflowRun, record: WorkflowAgent, signal: AbortSignal) => {
    for (;;) {
      if (signal.aborted) throw new WorkflowAgentStopped();
      if (record.startPending) return;
      const started = run.agentsStarted ?? 0;
      if (started >= maxAgentsPerRun) throw new Error(`A run starts at most ${maxAgentsPerRun} agents across its attempts`);
      const pending = run.agents.filter((agent) => agent.startPending).length;
      if (started + pending < maxAgentsPerRun) {
        record.startPending = true;
        return;
      }
      await new Promise<void>((resolve) => {
        const waiters = budgetWaiters.get(run) ?? new Set<() => void>();
        const wake = () => {
          waiters.delete(wake);
          signal.removeEventListener('abort', wake);
          resolve();
        };
        budgetWaiters.set(run, waiters);
        waiters.add(wake);
        signal.addEventListener('abort', wake, { once: true });
      });
    }
  };

  const readDelivered = (record: WorkflowAgent) => (sessionId: string, afterIdleId: string | null) =>
    record.delivered?.turn === agentTurnKey(sessionId, afterIdleId) ? record.delivered.outcome : undefined;

  const rememberPrompt = (run: WorkflowRun, record: WorkflowAgent, attempt: number) => async (afterIdleId: string | null) => {
    record.afterIdleId = afterIdleId;
    if (parseNodeKey(agentDirectory(run, record))) record.turnAttempt = attempt;
    delete record.pendingFollowUp;
    await persist(run, { immediate: true });
  };

  const takeAnswer = (slot: AnswerSlot | null, outcome: WorkflowTurnOutcome) => {
    if (!slot || slot.submitted || !outcome.answer) return;
    Object.assign(slot, { submitted: true, value: outcome.answer.value });
    slot.onSubmit?.();
  };

  const followUp = async (run: WorkflowRun, record: WorkflowAgent, slot: AnswerSlot, sessionId: string, correction: { attempt: number; text: string }, signal: AbortSignal) => {
    const directory = agentDirectory(run, record);
    if (parseNodeKey(directory) && !record.pendingFollowUp) {
      record.pendingFollowUp = correction;
      await persist(run, { immediate: true });
    }
    return agentSessions.followUp({
      directory,
      runId: run.id,
      agentKey: record.key,
      schema: slot.schema,
      sessionId,
      text: correction.text,
      signal,
      requestId: agentTurnRequestId(run, record, correction.attempt),
      readDelivered: readDelivered(record),
      onPrompt: rememberPrompt(run, record, correction.attempt),
    });
  };

  const settleTurn = async (run: WorkflowRun, record: WorkflowAgent, slot: AnswerSlot | null, sessionId: string, outcome: WorkflowTurnOutcome, signal: AbortSignal) => {
    let current = outcome;
    let value: unknown = current.text;
    for (let attempt = record.turnAttempt ?? 1; slot; attempt += 1) {
      takeAnswer(slot, current);
      if (slot.submitted && !signal.aborted) {
        current = { state: 'completed', text: current.text, errorMessage: '' };
        value = slot.value;
        break;
      }
      if (current.state !== 'completed') break;
      const parsed = parseJsonAnswer(current.text);
      const mismatch = parsed ? validateJsonSchema(slot.schema, parsed.value) : 'the answer is not JSON';
      if (parsed && !mismatch) {
        value = parsed.value;
        break;
      }
      if (attempt >= SCHEMA_ATTEMPTS) {
        current = { state: 'error', text: current.text, errorMessage: `The answer did not match the schema after ${SCHEMA_ATTEMPTS} attempts: ${mismatch}` };
        break;
      }
      log(run, `${record.label}: no answer matching the schema (${mismatch}); asking again, try ${attempt + 1} of ${SCHEMA_ATTEMPTS}`);
      current = await followUp(run, record, slot, sessionId, {
        attempt: attempt + 1,
        text: `No accepted answer yet: ${mismatch}. Hand it over with the ${WORKFLOW_ANSWER_TOOL} tool, or end your turn with only the JSON value.`,
      }, signal);
    }
    return { current, value };
  };

  const work = async (run: WorkflowRun, execution: Execution, record: WorkflowAgent, { prompt, options, forkFromSessionId, counted, reattach }: Work): Promise<WorkflowAgent['result']> => {
    const { signal } = execution.controller;
    const acquire = (nodeId: string | null) => execution.limiter.acquire(signal, nodeId);
    const source = forkFromSessionId ? [...run.agents, ...run.carried?.agents ?? []].find((agent) => agent.sessionId === forkFromSessionId) : undefined;
    const targetNode = parseNodeKey(agentDirectory(run, source ?? record))?.nodeId ?? null;
    const routed = Boolean(targetNode || (options.target && options.target.kind !== 'local'));
    let release;
    let committed = counted;
    let countedLocalHere = false;
    const enterPhase = () => {
      if (!record.phase) return;
      run.currentPhase = record.phase;
      if (!run.phases.includes(record.phase)) run.phases.push(record.phase);
    };
    const commitStart = () => {
      if (committed) return;
      run.agentsStarted = (run.agentsStarted ?? 0) + 1;
      committed = true;
      releaseStart(run, record);
    };
    const prepareStart = async (nodeId: string | null) => {
      if (!committed) await reserveStart(run, record, signal);
      if (nodeId === null) {
        countedLocalHere = !committed;
        commitStart();
        Object.assign(record, { state: 'running', startedAt: now() });
      }
      enterPhase();
      await persist(run);
      if (signal.aborted) throw new WorkflowAgentStopped();
    };
    try {
      if (forkFromSessionId && options.target) throw new Error('forkFrom runs on the machine of the agent it forks; drop target');
      if (reattach || !routed) release = await acquire(targetNode);
      if (reattach) {
        enterPhase();
        await persist(run);
        if (signal.aborted) throw new WorkflowAgentStopped();
      }
      const slot: AnswerSlot | null = options.schema ? {
        schema: options.schema,
        submitted: Boolean(record.submitted),
        value: record.submitted?.value,
        onSubmit() {
          record.submitted = { value: this.value };
          void persist(run).catch(() => undefined);
        },
      } : null;
      let sessionId: string;
      let outcome: WorkflowTurnOutcome;
      if (reattach && record.sessionId) {
        sessionId = record.sessionId;
        execution.sessions.add(sessionId);
        if (slot) answerSlots.set(sessionId, slot);
        const afterIdleId = record.afterIdleId ?? null;
        outcome = record.pendingFollowUp && slot
          ? await followUp(run, record, slot, sessionId, record.pendingFollowUp, signal)
          : record.delivered?.turn === agentTurnKey(sessionId, afterIdleId)
          ? record.delivered.outcome
          : await agentSessions.attach({
            directory: agentDirectory(run, record),
            runId: run.id,
            agentKey: record.key,
            requestId: record.turnAttempt === undefined ? undefined : agentTurnRequestId(run, record, record.turnAttempt),
            schema: options.schema,
            sessionId,
            afterIdleId,
            signal,
          });
      } else {
        const text = options.schema ? `${prompt}\n${schemaInstruction(options.schema)}` : prompt;
        if (source?.node && !record.node) {
          record.node = source.node;
        }
        if (!routed) await prepareStart(null);
        const start: Parameters<typeof agentSessions.start>[0] = {
          directory: forkFromSessionId ? agentDirectory(run, record) : run.directory,
          placement: forkFromSessionId ? undefined : record.node,
          parentSessionId: run.parentSessionId,
          runId: run.id,
          agentKey: record.key,
          requestId: agentTurnRequestId(run, record, 1),
          readDelivered: readDelivered(record),
          target: options.target,
          schema: options.schema,
          forkFromSessionId,
          title: record.label,
          agent: options.agent,
          model: options.model,
          allowTools: slot ? [WORKFLOW_ANSWER_TOOL] : [],
          readOnly: run.readOnly === true,
          text,
          signal,
          onSession: async (id) => {
            commitStart();
            Object.assign(record, { sessionId: id, state: 'running', startedAt: record.startedAt ?? now() });
            execution.sessions.add(id);
            await persist(run, { immediate: true });
            if (slot) answerSlots.set(id, slot);
          },
          onPrompt: rememberPrompt(run, record, 1),
          onPlaced: (placement) => {
            if (placement) record.node = placement;
            else delete record.node;
          },
          onSlotRefused: async () => {
            if (committed && !record.sessionId) {
              run.agentsStarted = Math.max(0, (run.agentsStarted ?? 0) - 1);
              committed = false;
            }
            releaseStart(run, record);
            record.state = 'queued';
            await persist(run);
          },
        };
        if (routed) {
          start.acquireTarget = acquire;
          start.beforeStart = prepareStart;
        }
        ({ sessionId, outcome } = await agentSessions.start(start));
        if (routed && slot) release = await acquire(parseNodeKey(agentDirectory(run, record))?.nodeId ?? null);
      }
      const { current, value } = await settleTurn(run, record, slot, sessionId, outcome, signal);
      execution.sessions.delete(sessionId);
      if (current.state !== 'completed') {
        Object.assign(record, {
          state: current.state === 'cancelled' ? 'stopped' : 'failed',
          endedAt: now(),
          error: current.errorMessage || (current.state === 'cancelled' ? 'The agent was stopped' : 'The agent failed'),
        });
        if (!signal.aborted) log(run, `${record.label} ${record.state === 'stopped' ? 'stopped' : 'failed'}: ${record.error}`);
        return null;
      }
      Object.assign(record, { state: 'completed', endedAt: now(), result: value });
      return value;
    } catch (error) {
      if (execution.parkAs) return null;
      const stopped = error instanceof WorkflowAgentStopped || signal.aborted;
      if (countedLocalHere && !record.sessionId && !stopped) {
        run.agentsStarted = (run.agentsStarted ?? 1) - 1;
        notifyBudget(run);
      }
      releaseStart(run, record);
      Object.assign(record, {
        state: stopped ? 'stopped' : 'failed',
        endedAt: now(),
        error: stopped ? 'The run was stopped' : (error instanceof Error ? error.message : String(error)),
      });
      if (!stopped) log(run, `${record.label} failed: ${record.error}`);
      return null;
    } finally {
      release?.();
      if (record.sessionId) answerSlots.delete(record.sessionId);
      if (!execution.parkAs) {
        if (record.sessionId) {
          execution.sessions.delete(record.sessionId);
          const read = await agentSessions.readUsage({ directory: agentDirectory(run, record), sessionId: record.sessionId }).catch(() => null) ?? record.delivered?.usage ?? null;
          if (read?.model) record.modelUsed = read.model;
          if (read) record.usage = read.usage;
        }
        await persist(run).catch((error) => {
          console.warn(`[workflows] agent ${record.key} of ${run.id} ended but could not be saved:`, error.message);
        });
        publishCallName(execution.named, options, record);
      }
    }
  };

  const findCarried = (run: WorkflowRun, key: string) => run.carried?.agents.find((agent) => agent.key === key && agent.state === 'completed');

  const dropCarried = (run: WorkflowRun, record: WorkflowAgent) => {
    const carried = run.carried?.agents ?? [];
    const index = carried.indexOf(record);
    if (index !== -1) carried.splice(index, 1);
  };

  const settle = async (run: WorkflowRun, execution: Execution, call: WorkflowAgentCall, options: AgentOptions, forkFromSessionId: string | null, key: string): Promise<WorkflowAgent['result']> => {
    const { prompt, phase } = call;
    const current = run.agents.find((agent) => agent.key === key);
    if (current) {
      if (current.state === 'completed') {
        publishCallName(execution.named, options, current);
        return current.result;
      }
      if (current.state === 'failed' || current.state === 'stopped') return null;
      const reattach = current.state === 'running' && Boolean(current.sessionId) && current.afterIdleId !== undefined;
      const counted = current.state === 'running' && !current.startPending;
      const recoveringMachineReceipt = counted && current.sessionId && parseNodeKey(agentDirectory(run, current));
      if (!reattach && !recoveringMachineReceipt) {
        delete current.sessionId;
        delete current.afterIdleId;
        delete current.submitted;
        delete current.turnAttempt;
        delete current.pendingFollowUp;
        current.state = 'queued';
      }
      return work(run, execution, current, { prompt, options, forkFromSessionId, counted, reattach });
    }

    let reused = findCarried(run, key);
    if (reused && options.id && reused.sessionId
      && await agentSessions.sessionGone({ directory: agentDirectory(run, reused), sessionId: reused.sessionId, signal: execution.controller.signal })
      && !execution.controller.signal.aborted) {
      dropCarried(run, reused);
      reused = undefined;
    }
    if (reused) {
      dropCarried(run, reused);
      const replayed = { ...reused, phase: phase ?? reused.phase, replayed: true };
      run.agents.push(replayed);
      publishCallName(execution.named, options, replayed);
      announce(run);
      return reused.result;
    }

    const record: WorkflowAgent = {
      key,
      label: options.label ?? truncate(prompt.replace(/\s+/g, ' ').trim(), 60),
      phase: phase ?? null,
      prompt: truncate(prompt, STORED_PROMPT_LIMIT),
      agent: options.agent,
      model: options.model,
      schema: options.schema,
      callName: options.id,
      state: 'queued',
    };
    run.agents.push(record);
    const contradiction = options.schema ? findSchemaContradiction(options.schema) : null;
    if (contradiction) {
      Object.assign(record, { state: 'failed', error: `The schema can never be satisfied: ${contradiction}` });
      announce(run);
      return null;
    }
    announce(run);
    return work(run, execution, record, { prompt, options, forkFromSessionId, counted: false, reattach: false });
  };

  return (run: WorkflowRun, execution: Execution, call: WorkflowAgentCall): Promise<WorkflowAgent['result']> => {
    const options = readAgentOptions(call.options);
    const forkFromSessionId = resolveForkSource(execution.named, options);
    const key = agentCallKey(call, forkFromSessionId);
    const inflight = execution.calls.get(key);
    if (inflight) return inflight;
    const running = settle(run, execution, call, options, forkFromSessionId, key);
    execution.calls.set(key, running);
    const forget = () => execution.calls.delete(key);
    void running.then(forget, forget);
    return running;
  };
};

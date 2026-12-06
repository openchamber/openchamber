import type { DispatchOutcome } from '../../dispatch-results/runtime.js';
import { WORKFLOW_ANSWER_TOOL } from '../../openchamber-control/actions.js';
import { agentCallKey, publishCallName, readAgentOptions, resolveForkSource } from '../agent-call.js';
import { WorkflowAgentStopped } from '../agent-session.js';
import type { AgentOptions, AnswerSlot, Execution, WorkflowRuntimeOptions, WorkflowSchema } from '../contracts.js';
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
  const rememberPrompt = (run: WorkflowRun, record: WorkflowAgent) => async (afterIdleId: string | null) => {
    record.afterIdleId = afterIdleId;
    await persist(run, { immediate: true });
  };

  const settleTurn = async (run: WorkflowRun, record: WorkflowAgent, slot: AnswerSlot | null, sessionId: string, outcome: DispatchOutcome, signal: AbortSignal) => {
    let current = outcome;
    let value: unknown = current.text;
    for (let attempt = 1; slot; attempt += 1) {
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
      current = await agentSessions.followUp({
        directory: run.directory,
        sessionId,
        text: `No accepted answer yet: ${mismatch}. Hand it over with the ${WORKFLOW_ANSWER_TOOL} tool, or end your turn with only the JSON value.`,
        signal,
        onPrompt: rememberPrompt(run, record),
      });
    }
    return { current, value };
  };

  const work = async (run: WorkflowRun, execution: Execution, record: WorkflowAgent, { prompt, options, forkFromSessionId, counted, reattach }: Work): Promise<WorkflowAgent['result']> => {
    const { signal } = execution.controller;
    let release;
    let countedHere = false;
    try {
      release = await execution.limiter.acquire(signal);
      if (!counted) {
        const started = run.agentsStarted ?? 0;
        if (started >= maxAgentsPerRun) {
          Object.assign(record, { state: 'failed', endedAt: now(), error: `A run starts at most ${maxAgentsPerRun} agents across its attempts` });
          log(run, `agent() refused: a run starts at most ${maxAgentsPerRun} agents across its attempts. Split the work into several runs.`);
          return null;
        }
        run.agentsStarted = started + 1;
        countedHere = true;
      }
      if (record.phase) {
        run.currentPhase = record.phase;
        if (!run.phases.includes(record.phase)) run.phases.push(record.phase);
      }
      if (!reattach) Object.assign(record, { state: 'running', startedAt: now() });
      await persist(run);
      if (signal.aborted) throw new WorkflowAgentStopped();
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
      let outcome: DispatchOutcome;
      if (reattach && record.sessionId) {
        sessionId = record.sessionId;
        execution.sessions.add(sessionId);
        if (slot) answerSlots.set(sessionId, slot);
        outcome = await agentSessions.attach({ directory: run.directory, sessionId, afterIdleId: record.afterIdleId ?? null, signal });
      } else {
        const text = options.schema ? `${prompt}\n${schemaInstruction(options.schema)}` : prompt;
        ({ sessionId, outcome } = await agentSessions.start({
          directory: run.directory,
          parentSessionId: run.parentSessionId,
          runId: run.id,
          forkFromSessionId,
          title: record.label,
          agent: options.agent,
          model: options.model,
          allowTools: slot ? [WORKFLOW_ANSWER_TOOL] : [],
          readOnly: run.readOnly === true,
          text,
          signal,
          onSession: async (id) => {
            record.sessionId = id;
            execution.sessions.add(id);
            await persist(run, { immediate: true });
            if (slot) answerSlots.set(id, slot);
          },
          onPrompt: rememberPrompt(run, record),
        }));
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
      if (countedHere && !record.sessionId && !stopped) run.agentsStarted = Number(run.agentsStarted) - 1;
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
          const read = await agentSessions.readUsage({ directory: run.directory, sessionId: record.sessionId }).catch(() => null);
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
      const counted = current.state === 'running';
      if (!reattach) {
        delete current.sessionId;
        delete current.afterIdleId;
        delete current.submitted;
        current.state = 'queued';
      }
      return work(run, execution, current, { prompt, options, forkFromSessionId, counted, reattach });
    }

    let reused = findCarried(run, key);
    if (reused && options.id && reused.sessionId
      && await agentSessions.sessionGone({ directory: run.directory, sessionId: reused.sessionId, signal: execution.controller.signal })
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

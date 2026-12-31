import { binding } from '../../../native.js';
import { WorkflowAgentStopped } from '../../../workflow-stopped.js';
import { parseNodeKey } from '../../nodes/paths.js';
import { WORKFLOW_ANSWER_TOOL } from '../../openchamber-control/actions.js';
import { agentCallKey, agentDirectory, agentTurnRequestId, publishCallName, readAgentOptions, resolveForkSource } from '../agent-call.js';
import { findSchemaContradiction, parseJsonAnswer, validateJsonSchema } from '../json-schema.js';
import { agentTurnKey } from '../machine-agents.js';
import type { WorkflowAgentCall } from '../../../../contracts/lib/workflows/sandbox.js';
import type { WorkflowAgent, WorkflowRun } from '../store.js';
import { truncate } from './report.js';
import { checkRoundCall, roundBudget } from './round.js';
import type * as API from '../../../../contracts/lib/workflows/engine/agent-runner.js';
import type { AgentOptions, AnswerSlot, Execution, WorkflowAgentSessions, WorkflowCallWork, WorkflowSchema, WorkflowTurnOutcome } from '../../../../contracts/lib/workflows/contracts.js';

const SCHEMA_ATTEMPTS = 3;
type Result = WorkflowAgent['result'];
type Report = (state: WorkflowCallWork) => void;
type Recovery = 'completed' | 'ended' | 'reattach' | 'receipt' | 'restart' | 'queued';
interface Settled { current: WorkflowTurnOutcome; value: Result }
interface Work {
  run: WorkflowRun;
  execution: Execution;
  record: WorkflowAgent;
  prompt: string;
  options: AgentOptions;
  fork: string | null;
  counted: boolean;
  reattach: boolean;
  report: Report;
}
const recover = binding<(record: WorkflowAgent, remote: boolean) => Recovery>('workflowRun.recover');
const finish = binding<(record: WorkflowAgent, turn: WorkflowTurnOutcome, value: Result, now: number) => boolean>('workflowRun.finish');
const carried = binding<(run: WorkflowRun, field: 'agents', key: string, remove: boolean) => WorkflowAgent | undefined>('workflowRun.carried');

const schemaInstruction = (schema: WorkflowSchema) => `
Your answer is a JSON value matching the JSON Schema below. Hand it over with the ${WORKFLOW_ANSWER_TOOL} tool: pass the value itself as answer, as a JSON object, not as text${schema.type === 'object' ? '' : ' (this schema is not an object, so pass { "value": <your value> })'}. It checks the value at once and says what to fix; call it again until it is accepted, then end your turn. If you do not have that tool, end your turn with only the JSON value and no text around it.
\`\`\`json
${JSON.stringify(schema, null, 2)}
\`\`\``;
const nodeOf = (run: WorkflowRun, record: WorkflowAgent) => parseNodeKey(agentDirectory(run, record))?.nodeId ?? null;

export const createAgentRunner: typeof API.createAgentRunner = ({ agentSessions, answerSlots, persist, announce, log, now, maxAgentsPerRun }) => {
  const readDelivered = (record: WorkflowAgent) => (sessionId: string, afterIdleId: string | null) =>
    record.delivered?.turn === agentTurnKey(sessionId, afterIdleId) ? record.delivered.outcome : undefined;
  const rememberPrompt = (run: WorkflowRun, record: WorkflowAgent, attempt: number) => async (afterIdleId: string | null) => {
    record.afterIdleId = afterIdleId;
    if (nodeOf(run, record)) record.turnAttempt = attempt;
    await persist(run, { immediate: true });
  };
  const addressOf = (run: WorkflowRun, record: WorkflowAgent, schema: WorkflowSchema | undefined) =>
    ({ runId: run.id, agentKey: record.key, schema, readDelivered: readDelivered(record) });

  async function settleTurn({ run, record, execution: { controller: { signal } } }: Work, slot: AnswerSlot | null, sessionId: string, outcome: WorkflowTurnOutcome): Promise<Settled> {
    let current = outcome;
    if (!slot) return { current, value: current.text };
    for (let attempt = record.turnAttempt ?? 1; ; attempt += 1) {
      if (!slot.submitted && current.answer) {
        Object.assign(slot, { submitted: true, value: current.answer.value });
        slot.onSubmit?.();
      }
      if (slot.submitted && !signal.aborted) {
        return { current: { state: 'completed', text: current.text, errorMessage: '' }, value: slot.value };
      }
      if (current.state !== 'completed') return { current, value: undefined };
      const parsed = parseJsonAnswer(current.text);
      const mismatch = parsed ? validateJsonSchema(slot.schema, parsed.value) : 'the answer is not JSON';
      if (parsed && !mismatch) return { current, value: parsed.value };
      if (attempt >= SCHEMA_ATTEMPTS) {
        const errorMessage = `The answer did not match the schema after ${SCHEMA_ATTEMPTS} attempts: ${mismatch}`;
        return { current: { state: 'error', text: current.text, errorMessage }, value: undefined };
      }
      log(run, `${record.label}: no answer matching the schema (${mismatch}); asking again, try ${attempt + 1} of ${SCHEMA_ATTEMPTS}`);
      current = await agentSessions.followUp({
        ...addressOf(run, record, slot.schema),
        directory: agentDirectory(run, record), sessionId, signal,
        text: `No accepted answer yet: ${mismatch}. Hand it over with the ${WORKFLOW_ANSWER_TOOL} tool, or end your turn with only the JSON value.`,
        requestId: agentTurnRequestId(run, record, attempt + 1),
        onPrompt: rememberPrompt(run, record, attempt + 1),
      });
    }
  }

  function slotFor(run: WorkflowRun, record: WorkflowAgent, schema: WorkflowSchema | undefined): AnswerSlot | null {
    if (!schema) return null;
    return {
      schema, submitted: Boolean(record.submitted), value: record.submitted?.value,
      onSubmit() {
        record.submitted = { value: this.value };
        void persist(run).catch(() => undefined);
      },
    };
  }

  async function work(item: Work): Promise<Result> {
    const { run, execution, record, options, fork, reattach, report } = item;
    const { signal } = execution.controller;
    const acquire = async (nodeId: string | null) => {
      report('blocked');
      const release = await execution.limiter.acquire(signal, nodeId);
      if (!nodeId) report('local');
      return release;
    };
    const waiting = (sessionId: string) => report(nodeOf(run, record) ? 'blocked' : { localSessionId: sessionId });
    const source = fork ? [...run.agents, ...run.carried?.agents ?? []].find(agent => agent.sessionId === fork) : undefined;
    const target = nodeOf(run, source ?? record);
    const routed = Boolean(target || (options.target && options.target.kind !== 'local'));
    let release: (() => void) | undefined;
    let charged = false;
    const charge = () => {
      if (item.counted || charged) return;
      run.agentsStarted = (run.agentsStarted ?? 0) + 1;
      charged = true;
    };

    async function begin(slot: AnswerSlot | null) {
      if (source?.node && !record.node) record.node = source.node;
      const start: Parameters<WorkflowAgentSessions['start']>[0] = {
        ...addressOf(run, record, options.schema),
        directory: fork ? agentDirectory(run, record) : run.directory,
        placement: fork ? undefined : record.node,
        parentSessionId: run.parentSessionId,
        requestId: agentTurnRequestId(run, record, 1),
        target: options.target,
        forkFromSessionId: fork,
        title: record.label,
        agent: options.agent,
        model: options.model,
        approvedRound: Boolean(run.round),
        allowTools: slot ? [WORKFLOW_ANSWER_TOOL] : [],
        readOnly: run.readOnly === true,
        text: options.schema ? `${item.prompt}\n${schemaInstruction(options.schema)}` : item.prompt,
        signal,
        async onSession(id) {
          charge();
          Object.assign(record, { sessionId: id, state: 'running', startedAt: record.startedAt ?? now() });
          execution.sessions.add(id);
          await persist(run, { immediate: true });
          if (slot) answerSlots.set(id, slot);
        },
        async onPrompt(idleId) {
          await rememberPrompt(run, record, 1)(idleId);
          if (record.sessionId) waiting(record.sessionId);
        },
        async onPlaced(placement) {
          record.node = placement;
          await persist(run);
          if (signal.aborted) throw new WorkflowAgentStopped();
        },
      };
      if (routed) start.acquireTarget = acquire;
      const answer = await agentSessions.start(start);
      if (routed && slot) release = await acquire(nodeOf(run, record));
      return answer;
    }

    async function rejoin(sessionId: string, slot: AnswerSlot | null) {
      execution.sessions.add(sessionId);
      if (slot) answerSlots.set(sessionId, slot);
      const afterIdleId = record.afterIdleId ?? null;
      waiting(sessionId);
      const outcome = readDelivered(record)(sessionId, afterIdleId) ?? await agentSessions.attach({
        ...addressOf(run, record, options.schema),
        directory: agentDirectory(run, record), sessionId, afterIdleId, signal,
        requestId: record.turnAttempt === undefined ? undefined : agentTurnRequestId(run, record, record.turnAttempt),
      });
      return { sessionId, outcome };
    }

    async function conclude() {
      if (record.sessionId) {
        execution.sessions.delete(record.sessionId);
        const read = await agentSessions.readUsage({ directory: agentDirectory(run, record), sessionId: record.sessionId }).catch(() => null)
          ?? record.delivered?.usage ?? null;
        if (read?.model) record.modelUsed = read.model;
        if (read) record.usage = read.usage;
      }
      await persist(run).catch(error => console.warn(`[workflows] agent ${record.key} of ${run.id} ended but could not be saved:`, error.message));
      publishCallName(execution.named, options, record);
    }

    try {
      if (fork && options.target) throw new Error('forkFrom runs on the machine of the agent it forks; drop target');
      if (routed) report('blocked');
      if (reattach || !routed) release = await acquire(target);
      const budget = run.round ? roundBudget(run.round) : maxAgentsPerRun;
      if (!item.counted && (run.agentsStarted ?? 0) >= budget) {
        const limit = `a run starts at most ${budget} agents across its attempts`;
        Object.assign(record, { state: 'failed', endedAt: now(), error: `A${limit.slice(1)}` });
        log(run, `agent() refused: ${limit}. Split the work into several runs.`);
        return null;
      }
      if (!routed) charge();
      if (record.phase) {
        run.currentPhase = record.phase;
        if (!run.phases.includes(record.phase)) run.phases.push(record.phase);
      }
      if (!reattach && !routed) Object.assign(record, { state: 'running', startedAt: now() });
      await persist(run);
      if (signal.aborted) throw new WorkflowAgentStopped();
      const slot = slotFor(run, record, options.schema);
      const { sessionId, outcome } = reattach && record.sessionId ? await rejoin(record.sessionId, slot) : await begin(slot);
      const { current, value } = await settleTurn(item, slot, sessionId, outcome);
      execution.sessions.delete(sessionId);
      if (finish(record, current, value, now())) return value;
      if (!signal.aborted) log(run, `${record.label} ${record.state}: ${record.error}`);
      return null;
    } catch (error) {
      if (execution.parkAs) return null;
      const stopped = error instanceof WorkflowAgentStopped || signal.aborted;
      if (charged && !record.sessionId && !stopped) run.agentsStarted = Number(run.agentsStarted) - 1;
      Object.assign(record, {
        state: stopped ? 'stopped' : 'failed', endedAt: now(),
        error: stopped ? 'The run was stopped' : error instanceof Error ? error.message : String(error),
      });
      if (!stopped) log(run, `${record.label} failed: ${record.error}`);
      return null;
    } finally {
      if (!execution.parkAs) report('local');
      release?.();
      if (record.sessionId) answerSlots.delete(record.sessionId);
      if (!execution.parkAs) await conclude();
    }
  }

  async function settle(run: WorkflowRun, execution: Execution, { prompt, phase }: WorkflowAgentCall, options: AgentOptions, fork: string | null, key: string, report: Report): Promise<Result> {
    const item = { run, execution, prompt, options, fork, report };
    const current = run.agents.find(agent => agent.key === key);
    if (current) {
      const recovery = recover(current, Boolean(nodeOf(run, current)));
      if (recovery === 'ended') return null;
      if (recovery === 'completed') {
        publishCallName(execution.named, options, current);
        return current.result;
      }
      return work({ ...item, record: current, counted: recovery !== 'queued', reattach: recovery === 'reattach' });
    }
    const reused = carried(run, 'agents', key, false);
    if (reused) {
      const { signal } = execution.controller;
      const gone = !run.round && options.id && reused.sessionId
        && await agentSessions.sessionGone({ directory: agentDirectory(run, reused), sessionId: reused.sessionId, signal }) && !signal.aborted;
      const list = run.carried?.agents ?? [];
      const index = list.indexOf(reused);
      if (index !== -1) list.splice(index, 1);
      if (!gone) {
        const replayed = { ...reused, phase: phase ?? reused.phase, replayed: true };
        run.agents.push(replayed);
        publishCallName(execution.named, options, replayed);
        announce(run);
        return reused.result;
      }
    }
    const record: WorkflowAgent = {
      key, label: options.label ?? truncate(prompt.replace(/\s+/g, ' ').trim(), 60), phase: phase ?? null, prompt: truncate(prompt, 20_000),
      agent: options.agent, model: options.model, schema: options.schema, callName: options.id, state: 'queued',
    };
    if (options.target?.kind === 'auto') record.chosenByAuto = true;
    run.agents.push(record);
    const contradiction = options.schema ? findSchemaContradiction(options.schema) : null;
    if (contradiction) Object.assign(record, { state: 'failed', error: `The schema can never be satisfied: ${contradiction}` });
    announce(run);
    return contradiction ? null : work({ ...item, record, counted: false, reattach: false });
  }

  return (run, execution, call, report) => {
    const options = readAgentOptions(call.options);
    if (run.round) checkRoundCall(run.round, options);
    const fork = resolveForkSource(execution.named, options);
    const key = agentCallKey(call, fork);
    const inflight = execution.calls.get(key);
    if (inflight) {
      report('blocked');
      return inflight;
    }
    const running = settle(run, execution, call, options, fork, key, report);
    execution.calls.set(key, running);
    const forget = () => execution.calls.delete(key);
    void running.then(forget, forget);
    return running;
  };
};

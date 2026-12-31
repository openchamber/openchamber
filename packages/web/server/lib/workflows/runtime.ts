import crypto from 'node:crypto';
import { z } from 'zod';
import { asNonEmptyString, isPlainObject, isString } from '../shared/guards.js';
import { createMessageId } from '../dispatch-results/runtime.js';
import { formatSyntheticConflictWarning, sendSyntheticWithConflictRecovery } from '../opencode/synthetic-conflict.js';
import { parseNodeKey } from '../nodes/paths.js';
import { WORKFLOW_ANSWER_TOOL } from '../openchamber-control/actions.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { normalizeFolderPath } from '../openchamber-control/session-folders.js';
import { hasErrorMessage, hasErrorStatus, isAnswerWrapper } from './contracts.js';
import { agentDirectory, agentTurnRequestId } from './agent-call.js';
import { createAgentRunner } from './engine/agent-runner.js';
import { createExecutionEngine, fileCarried } from './engine/execution.js';
import { createWorkflowQuestions } from './engine/questions.js';
import { readRound, roundDescription } from './engine/round.js';
import { isResumable, reportText, summarizeRun, truncate } from './engine/report.js';
import { WorkflowArgsError, applyWorkflowArgs } from './args.js';
import type { WorkflowArgsSpec } from './args.js';
import type { JsonValue } from '../shared/json-values.js';
import { validateJsonSchema, parseJsonAnswer } from './json-schema.js';
import { readWorkflowProcessStart } from './process-owner.js';
import { createSavedWorkflows } from './saved.js';
import { WorkflowScriptError, parseWorkflowScript, plannedPhases } from './script.js';
import { planWorkflowScript } from './script-plan.js';
import { isWorkflowRunId } from './store.js';
import { createWorkflowReplies } from './webhooks/reply.js';
import type { WorkflowRun } from './store.js';
import type { AnswerSlot, DeliveredTurn, Ending, Execution, ProposeOptions, RunInput, TriggeredStart, WorkflowInput, WorkflowRuntimeOptions, WorkflowSchema, WorkflowScope } from './contracts.js';
import { isProcessAlive as isPidAlive } from '../shared/process-alive.js';

export { lightenWorkflowRun, summarizeRun } from './engine/report.js';
export const MAX_CONCURRENT_AGENTS = 8;
export const MAX_AGENTS_PER_RUN = 200;
const MAX_LOGS = 200;
const MAX_ARGS_LENGTH = 50_000;
const BROADCAST_THROTTLE_MS = 250;
const DELIVERY_ATTEMPTS = 4;
const DELIVERY_BASE_DELAY_MS = 2_000;
const WORKFLOW_RESULT_SOURCE = 'openchamber-workflow';
const EARLIER_ENGINE = 'An earlier version of OpenChamber made this run, so it cannot be resumed: run the workflow again';

const createRunId = () => `wf_${crypto.randomBytes(12).toString('base64url').replace(/[-_]/g, '').slice(0, 16).padEnd(16, '0')}`;

const submittedAnswerCandidates = (raw: WorkflowInput['answer'], schema: WorkflowSchema) => {
  const candidates: unknown[] = [];
  if (schema?.type !== 'object' && isAnswerWrapper(raw) && Object.hasOwn(raw, 'value')) candidates.push(raw.value);
  if (isString(raw)) {
    const parsed = parseJsonAnswer(raw);
    if (parsed) candidates.push(parsed.value);
  }
  candidates.push(raw);
  return candidates;
};

export const createWorkflowRuntime = ({
  store,
  agentSessions,
  postSynthetic,
  broadcast = () => {},
  isEnabled = async () => true,
  startsWithoutApproval = async (_sessionId: string) => false,
  onQuestionChange = () => {},
  onWorkChanged = () => {},
  onTriggeredRunEnded = () => {},
  webhooksForcedReadOnly = () => false,
  postWebhookReply = async () => { throw new Error('This server cannot post replies'); },
  fsPromises,
  path,
  now = Date.now,
  sleep = (duration) => new Promise((resolve) => setTimeout(resolve, duration)),
  maxConcurrentAgents = MAX_CONCURRENT_AGENTS,
  maxAgentsPerRun = MAX_AGENTS_PER_RUN,
  pid = process.pid,
  isProcessAlive = isPidAlive,
  readProcessStart = readWorkflowProcessStart,
}: WorkflowRuntimeOptions) => {
  const active = new Map<string, Execution>();
  const answerSlots = new Map<string, AnswerSlot>();
  const broadcastTimers = new Map<string, ReturnType<typeof setTimeout>>();

  const announce = (run: WorkflowRun, { immediate = false }: { immediate?: boolean } = {}) => {
    const send = () => {
      broadcastTimers.delete(run.id);
      broadcast({ type: 'openchamber:workflow-run', properties: { run: summarizeRun(run) } }, run);
    };
    if (immediate) {
      clearTimeout(broadcastTimers.get(run.id));
      send();
      return;
    }
    if (broadcastTimers.has(run.id)) return;
    const timer = setTimeout(send, BROADCAST_THROTTLE_MS);
    timer.unref?.();
    broadcastTimers.set(run.id, timer);
  };

  const removedRuns = new Set<string>();

  const announceRemoval = ({ id, parentSessionId }: Pick<WorkflowRun, 'id' | 'parentSessionId'>) => {
    clearTimeout(broadcastTimers.get(id));
    broadcastTimers.delete(id);
    broadcast({ type: 'openchamber:workflow-run-removed', properties: { runId: id, parentSessionId } });
  };

  const saveRun = async (run: WorkflowRun) => {
    for (const pruned of await store.save(run)) announceRemoval(pruned);
  };

  const persist = async (run: WorkflowRun, options?: { immediate?: boolean }) => {
    if (removedRuns.has(run.id)) return;
    try {
      await saveRun(run);
    } catch {
      throw new OpenChamberControlError('Could not save workflow run', 500);
    }
    if (removedRuns.has(run.id)) return;
    announce(run, options);
  };

  const withRollback = async <Run extends WorkflowRun>(run: Run, transition: () => Promise<void>) => {
    const before = { ...run };
    try {
      await transition();
    } catch (error) {
      if (!removedRuns.has(run.id)) {
        for (const key in run) {
          if (Object.hasOwn(run, key) && !Object.hasOwn(before, key)) delete run[key];
        }
        Object.assign(run, before);
        if (await store.get(run.id)) announce(run, { immediate: true });
      }
      throw error;
    }
  };

  const assertEnabled = async () => {
    if (!await isEnabled()) throw new OpenChamberControlError('Workflows are turned off in OpenChamber settings', 403);
  };

  const requireRun = async (runId: WorkflowInput['runId'], parentSessionId?: string | null) => {
    const id = asNonEmptyString(runId);
    if (!id || !isWorkflowRunId(id)) throw new OpenChamberControlError('runId is required: the id workflow.run answered', 400);
    const run = await store.get(id);
    if (!run) throw new OpenChamberControlError(`No workflow run ${id}`, 404);
    if (parentSessionId && run.parentSessionId !== parentSessionId) {
      throw new OpenChamberControlError(`Workflow run ${id} belongs to another session`, 403);
    }
    return run;
  };

  const saved = createSavedWorkflows({ fsPromises, path });

  const readScript = async (input: WorkflowInput, directory?: string | null) => {
    const name = asNonEmptyString(input.name);
    const script = asNonEmptyString(input.script);
    if (script && name) throw new OpenChamberControlError('Provide script or name, not both', 400);
    if (script) return script;
    if (!name) throw new OpenChamberControlError('script is required, or name of a saved workflow', 400);
    if (!directory) throw new OpenChamberControlError('A saved workflow needs the session directory', 400);
    return saved.read(directory, name);
  };

  const parse = (script: string) => {
    try {
      return parseWorkflowScript(script);
    } catch (error) {
      if (error instanceof WorkflowScriptError) throw new OpenChamberControlError(error.message, 400);
      throw error;
    }
  };

  const readPlan = (parsed: ReturnType<typeof parse>, args: JsonValue | undefined) => {
    try {
      return planWorkflowScript(parsed, args);
    } catch (error) {
      console.warn('[workflows] could not read the models of a proposed script:', error instanceof Error ? error.message : error);
      return undefined;
    }
  };

  const readArgs = (raw: WorkflowInput['args'], limit = MAX_ARGS_LENGTH): JsonValue | undefined => {
    if (raw === undefined) return undefined;
    let value = raw;
    if (isString(raw) && /^\s*[[{]/.test(String(raw))) {
      try {
        value = JSON.parse(String(raw));
      } catch {
        throw new OpenChamberControlError('args must be an object; it arrived as a string that is not JSON', 400);
      }
    }
    const serialized = JSON.stringify(value);
    if (serialized === undefined) throw new OpenChamberControlError('args must be JSON', 400);
    if (serialized.length > limit) throw new OpenChamberControlError(`args is ${serialized.length} characters as JSON; the limit is ${limit}`, 400);
    return JSON.parse(serialized);
  };

  const fitArgs = (spec: WorkflowArgsSpec | null, args: JsonValue | undefined, mode: 'check' | 'defaults'): JsonValue | undefined => {
    if (!spec) return args;
    try {
      return applyWorkflowArgs(spec, args, mode);
    } catch (error) {
      if (error instanceof WorkflowArgsError) throw new OpenChamberControlError(error.message, 400);
      throw error;
    }
  };

  const uncommittedReports = new WeakSet<NonNullable<WorkflowRun['report']>>();
  const rotatedReports = new WeakSet<NonNullable<WorkflowRun['report']>>();

  const deliverReport = async (run: WorkflowRun) => {
    const report = run.report;
    if (!report || report.delivered || uncommittedReports.has(report) || !run.parentSessionId) return;
    const parentSessionId = run.parentSessionId;
    const payload = {
      text: reportText(run),
      description: run.name,
      metadata: { source: WORKFLOW_RESULT_SOURCE, runId: run.id, name: run.name, state: run.state },
      delivery: 'steer' as const,
      resume: report.resume,
    };
    for (let attempt = 1; attempt <= DELIVERY_ATTEMPTS; attempt += 1) {
      if (run.report !== report) return;
      try {
        const outcome = await sendSyntheticWithConflictRecovery(report.messageId, {
          now,
          isCurrent: () => run.report === report && !report.delivered,
          send: (id) => postSynthetic(parentSessionId, { id, ...payload }),
          rotateId: rotatedReports.has(report) ? undefined : async (conflictingId) => {
            if (run.report !== report || report.delivered || report.messageId !== conflictingId) return null;
            const next = createMessageId(now());
            report.messageId = next;
            try { await persist(run, { immediate: true }); } catch (error) { report.messageId = conflictingId; throw error; }
            if (run.report !== report || report.delivered) return null;
            rotatedReports.add(report);
            return next;
          },
          onConflict: (event) => console.warn(formatSyntheticConflictWarning('workflows', { sessionID: parentSessionId, entityId: run.id }, event)),
        });
        if (outcome === 'aborted') return;
      } catch (error) {
        if (!hasErrorStatus(error) || error.status !== 404) {
          console.warn(`[workflows] delivering the report of ${run.id} failed:`, (hasErrorMessage(error) ? error.message : undefined) ?? error);
          await sleep(DELIVERY_BASE_DELAY_MS * 2 ** (attempt - 1));
          continue;
        }
      }
      if (run.report !== report || report.delivered) return;
      report.delivered = true;
      await persist(run, { immediate: true }).catch((error) => {
        console.warn(`[workflows] report ${report.messageId} of ${run.id} was delivered but its marker was not saved:`, error.message);
      });
      return;
    }
  };

  const settleRun = async (run: WorkflowRun, state: Ending['state'], { error, result, resume }: Omit<Ending, 'state'>) => {
    run.state = state;
    run.endedAt = now();
    if (error) run.error = error;
    else delete run.error;
    if (result !== undefined) run.result = result;
    if (!run.parentSessionId) {
      await persist(run, { immediate: true });
      if (run.trigger) onTriggeredRunEnded(run.trigger.key);
      return;
    }
    const report = { messageId: createMessageId(now()), delivered: false, resume };
    uncommittedReports.add(report);
    run.report = report;
    await persist(run, { immediate: true });
    uncommittedReports.delete(report);
  };

  const log = (run: WorkflowRun, message: string, notify = true) => {
    run.logs.push({ at: now(), message: truncate(message, 2_000) });
    if (run.logs.length > MAX_LOGS) run.logs.splice(0, run.logs.length - MAX_LOGS);
    if (notify) announce(run);
  };

  const answer = async (input: WorkflowInput, { sessionId }: { sessionId: string }) => {
    const slot = answerSlots.get(sessionId);
    if (!slot) {
      throw new OpenChamberControlError(`${WORKFLOW_ANSWER_TOOL} is only for a workflow agent whose prompt asks for a schema answer`, 403);
    }
    if (input.answer === undefined) throw new OpenChamberControlError('answer is required: your answer as a JSON object', 400);
    const candidates = submittedAnswerCandidates(input.answer, slot.schema);
    const value = candidates.find((candidate) => !validateJsonSchema(slot.schema, candidate));
    if (value === undefined) {
      const mismatch = validateJsonSchema(slot.schema, candidates[0]);
      throw new OpenChamberControlError(`The answer does not match the schema: ${mismatch}. Fix it and call ${WORKFLOW_ANSWER_TOOL} again.`, 400);
    }
    if (slot.saveAnswer) {
      const json = z.json().safeParse(value);
      if (!json.success) throw new OpenChamberControlError('The answer must be a JSON value', 400);
      await slot.saveAnswer(json.data);
    }
    Object.assign(slot, { submitted: true, value });
    slot.onSubmit?.();
    return { accepted: true, note: 'Accepted as your answer. End your turn now; nothing else you write is read.' };
  };

  const holdAnswer = (sessionId: string, slot: AnswerSlot) => {
    answerSlots.set(sessionId, slot);
    return () => {
      if (answerSlots.get(sessionId) === slot) answerSlots.delete(sessionId);
    };
  };

  const pendingWorkflowNodes = async () => {
    const nodes = new Set<string>();
    for (const runId of active.keys()) {
      const run = await store.get(runId);
      if (!run) continue;
      for (const agent of run.agents) {
        if (agent.state !== 'running' && agent.state !== 'queued') continue;
        const machine = parseNodeKey(agentDirectory(run, agent));
        if (machine) nodes.add(machine.nodeId);
      }
    }
    return nodes;
  };

  const receiveAgentTurn = async ({ runId, agentKey, nodeId, requestId, turn, outcome, usage }: DeliveredTurn) => {
    const run = isWorkflowRunId(runId) ? await store.get(runId) : null;
    const record = run?.agents.find((agent) => agent.key === agentKey);
    if (!run || !record || removedRuns.has(runId)) return false;
    if (parseNodeKey(agentDirectory(run, record))?.nodeId !== nodeId) return false;
    if (requestId && requestId !== agentTurnRequestId(run, record, record.turnAttempt ?? 1)) return false;
    if (record.delivered?.turn !== turn) {
      const previous = record.delivered;
      record.delivered = { turn, outcome, usage };
      try {
        await saveRun(run);
      } catch (error) {
        record.delivered = previous;
        throw error;
      }
      if (!removedRuns.has(runId)) announce(run, { immediate: true });
    }
    agentSessions.takeTurn?.(nodeId, turn);
    return true;
  };

  const questions = createWorkflowQuestions({ persist, announce, log, now, onQuestionChange });
  const runAgent = createAgentRunner({ agentSessions, answerSlots, persist, announce, log, now, maxAgentsPerRun });

  const stopping = new Set<string>();
  const hasRunnableWork = (canContinueSession: (sessionId: string) => boolean) => {
    if (stopping.size || engine.hasReportsInFlight()) return true;
    for (const execution of active.values()) {
      if (execution.runnable || execution.parkAs || execution.stopReason) return true;
      for (const { state } of execution.callWork) {
        if (state === 'local' || (state !== 'blocked' && canContinueSession(state.localSessionId))) return true;
      }
    }
    return false;
  };

  const stopParked = async (run: WorkflowRun, reason: string) => {
    if (stopping.has(run.id)) return { runId: run.id, state: run.state };
    stopping.add(run.id);
    onWorkChanged();
    try {
      await Promise.allSettled(run.agents.filter((agent) => agent.state === 'running' || agent.state === 'queued').map(async (agent) => {
        if (agent.sessionId) await agentSessions.interrupt(agentDirectory(run, agent), agent.sessionId);
        Object.assign(agent, { state: 'stopped', endedAt: now(), error: 'The run was stopped' });
      }));
      fileCarried(run);
      questions.hideOpen(run);
      await store.removeState(run.id);
      delete run.wakePending;
      await withRollback(run, () => settleRun(run, 'stopped', { error: reason, resume: false }));
      await deliverReport(run);
    } finally {
      stopping.delete(run.id);
      onWorkChanged();
    }
    return { runId: run.id, state: run.state };
  };

  const engine = createExecutionEngine({
    store,
    active,
    agentSessions,
    questions,
    runAgent,
    reply: createWorkflowReplies({ post: postWebhookReply, forcedReadOnly: webhooksForcedReadOnly, persist, log, now }),
    persist,
    withRollback,
    announce,
    log,
    settleRun,
    deliverReport,
    stopParked,
    parseBody: (script) => parseWorkflowScript(script, false),
    now,
    pid,
    readProcessStart,
    maxConcurrentAgents,
    onWorkChanged,
  });

  const check = async (input: WorkflowInput, { directory }: WorkflowScope = {}) => {
    await assertEnabled();
    const parsed = parse(await readScript(input, directory));
    return {
      name: parsed.meta.name,
      description: parsed.meta.description,
      phases: plannedPhases(parsed),
      limits: { concurrentAgents: maxConcurrentAgents, agentsPerRun: maxAgentsPerRun },
      round: input.roundPlan === undefined ? undefined : roundDescription(readRound(input.roundPlan, maxAgentsPerRun)),
    };
  };

  const propose = async (input: WorkflowInput, { sessionId, directory, scriptDirectory = directory }: WorkflowScope, { approved = false, origin, trigger, note = 'Started without approval: OpenChamber settings let agents start workflow runs', argsLimit, readOnly, savedName = asNonEmptyString(input.name) ?? undefined, ownerless = false, fromTrigger = Boolean(trigger), argsMode = fromTrigger ? 'defaults' : 'check' }: ProposeOptions = {}) => {
    await assertEnabled();
    if (!sessionId && !trigger && !ownerless) throw new OpenChamberControlError('workflow.run needs the calling session', 400);
    if (!directory) throw new OpenChamberControlError('workflow.run needs the session directory', 400);
    if (sessionId && [...active.values()].some((execution) => execution.sessions.has(sessionId))) {
      throw new OpenChamberControlError('An agent of a workflow cannot start another workflow; do your piece of the work and answer', 403);
    }
    const script = await readScript(input, scriptDirectory);
    const parsed = parse(script);
    const round = input.roundPlan === undefined ? undefined : readRound(input.roundPlan, maxAgentsPerRun);
    if (round && (!sessionId || trigger || origin || !input.script || parseNodeKey(directory))) {
      throw new OpenChamberControlError('A round requires an inline proposal from its owning session', 400);
    }
    const args = fitArgs(parsed.meta.args, readArgs(input.args, argsLimit), argsMode);
    const run: WorkflowRun = {
      version: store.version,
      id: createRunId(),
      parentSessionId: sessionId ?? null,
      directory,
      name: parsed.meta.name,
      description: round ? `${roundDescription(round)} ${parsed.meta.description}` : parsed.meta.description,
      round,
      phases: plannedPhases(parsed),
      script,
      args,
      state: 'awaiting-approval',
      attempt: 0,
      agentsStarted: 0,
      createdAt: now(),
      currentPhase: null,
      agents: [],
      steps: [],
      questions: [],
      logs: [],
    };
    if (!approved) run.plan = readPlan(parsed, args);
    if (origin) run.origin = origin;
    if (trigger) run.trigger = trigger;
    if (readOnly) run.readOnly = true;
    if (savedName) run.savedName = savedName;
    else run.inline = true;
    if (fromTrigger) run.fromTrigger = true;
    if (approved) {
      log(run, note, false);
      await engine.admit(run, { attempt: true });
    } else {
      await persist(run, { immediate: true });
    }
    return {
      runId: run.id,
      state: run.state,
      name: run.name,
      phases: run.phases,
      note: approved
        ? 'The run started without waiting for approval: the user allows that in OpenChamber settings. They see it in the chat and can stop it. The report arrives here as a message when the run ends. Do not poll or wait for it: end your turn or carry on with other work.'
        : 'The user sees the plan in the chat and approves or declines it. The report arrives here as a message when the run ends, or a note if they decline. Do not poll or wait for it: end your turn or carry on with other work.',
    };
  };

  const approve = async ({ runId }: RunInput) => {
    await assertEnabled();
    const run = await requireRun(runId);
    if (run.state !== 'awaiting-approval') throw new OpenChamberControlError(`The run is ${run.state}, not waiting for approval`, 409);
    await engine.admit(run, { attempt: true });
    return { runId: run.id, state: 'running' };
  };

  const decline = async ({ runId }: RunInput) => {
    const run = await requireRun(runId);
    if (run.state !== 'awaiting-approval') throw new OpenChamberControlError(`The run is ${run.state}, not waiting for approval`, 409);
    await withRollback(run, () => settleRun(run, 'declined', { resume: false }));
    await deliverReport(run);
    return { runId: run.id, state: run.state };
  };

  const stop = async ({ runId }: RunInput, { sessionId }: WorkflowScope = {}) => {
    const run = await requireRun(runId, sessionId);
    const reason = sessionId ? 'The agent stopped the workflow.' : 'The user stopped the workflow.';
    const execution = active.get(run.id);
    if (!execution) {
      if (run.state === 'awaiting-approval') return decline({ runId: run.id });
      if (run.state === 'waiting' || (run.state === 'running' && !ownedByLiveServer(run))) return stopParked(run, reason);
      throw new OpenChamberControlError(`The run is ${run.state}, not running`, 409);
    }
    execution.stopReason ??= reason;
    onWorkChanged();
    execution.sandbox?.terminate();
    return { runId: run.id, state: 'stopping' };
  };

  const resume = async ({ runId }: RunInput, { sessionId }: WorkflowScope = {}) => {
    await assertEnabled();
    const run = await requireRun(runId, sessionId);
    if (active.has(run.id) || run.state === 'running' || run.state === 'waiting') throw new OpenChamberControlError('The run is already running', 409);
    if (run.version === 1) throw new OpenChamberControlError(EARLIER_ENGINE, 409);
    if (!isResumable(run)) {
      throw new OpenChamberControlError(`The run is ${run.state}; only a failed or stopped run, or a completed one with failed agents, resumes. Propose a new one with workflow.run`, 409);
    }
    const reused = run.agents.filter((agent) => agent.state === 'completed').length;
    if (run.trigger?.kind === 'webhook' && webhooksForcedReadOnly()) run.readOnly = true;
    await engine.admit(run, { attempt: true });
    return { runId: run.id, state: 'running', reused };
  };

  const status = async ({ runId }: RunInput, { sessionId }: WorkflowScope = {}) => summarizeRun(await requireRun(runId, sessionId));

  const remove = async ({ runId }: RunInput) => {
    const run = await requireRun(runId);
    if (run.state === 'running' || run.state === 'waiting' || run.state === 'awaiting-approval') {
      throw new OpenChamberControlError('Stop or decline the run before deleting it', 409);
    }
    removedRuns.add(run.id);
    const report = run.report;
    delete run.report;
    try {
      await store.remove(run.id);
    } catch (error) {
      removedRuns.delete(run.id);
      if (report) run.report = report;
      throw error;
    }
    announceRemoval(run);
    return { runId: run.id, removed: true };
  };

  const readSavedSource = async (run: WorkflowRun, directory: string) => {
    if (run.inline) return null;
    const name = run.savedName ?? run.name;
    try {
      return { name, current: await saved.read(directory, name) };
    } catch (error) {
      if (!(error instanceof OpenChamberControlError) || error.statusCode !== 404) throw error;
      return run.savedName ? { name, current: null } : null;
    }
  };

  const detail = async ({ runId, scriptDirectory }: RunInput & { scriptDirectory?: string | undefined }) => {
    const run = await requireRun(runId);
    const directory = scriptDirectory ?? run.directory;
    const source = await readSavedSource(run, directory).catch(() => undefined);
    const savedFile = source && {
      name: source.name,
      path: path.relative(directory, saved.pathOf(directory, source.name)),
      status: source.current === null ? 'missing' : source.current.trim() === run.script.trim() ? 'same' : 'changed',
    };
    return { runId: run.id, logs: run.logs, script: run.script, args: run.args, result: run.result, saved: savedFile,
      roundPlan: run.round?.plan };
  };

  const agentDetail = async ({ runId, key }: RunInput & { key: string }) => {
    const run = await requireRun(runId);
    const record = run.agents.find((candidate) => candidate.key === key);
    if (!record) throw new OpenChamberControlError(`No agent ${key} in run ${run.id}`, 404);
    return { key: record.key, prompt: record.prompt, schema: record.schema, result: record.result, error: record.error };
  };

  const result = async ({ runId, agent }: WorkflowInput, { sessionId }: WorkflowScope = {}) => {
    const run = await requireRun(runId, sessionId);
    const wanted = asNonEmptyString(agent);
    if (!wanted) {
      return { runId: run.id, state: run.state, result: run.result, error: run.error };
    }
    const record = run.agents.find((candidate) => candidate.key === wanted || candidate.sessionId === wanted);
    if (!record) throw new OpenChamberControlError(`No agent ${wanted} in run ${run.id}; workflow.status lists their keys and session ids`, 404);
    return {
      runId: run.id,
      agent: { key: record.key, label: record.label, phase: record.phase, state: record.state, sessionId: record.sessionId, prompt: record.prompt, result: record.result, error: record.error },
    };
  };

  const list = async ({ sessionId }: { sessionId: string }) => {
    const runs = await store.list();
    return runs.filter((run) => run.parentSessionId === sessionId).map(summarizeRun);
  };

  const listByDirectory = async ({ directories }: { directories: string[] }) => {
    const wanted = new Set(directories.map(normalizeFolderPath));
    const runs = await store.list();
    return runs.filter((run) => wanted.has(normalizeFolderPath(run.directory))).map(summarizeRun);
  };

  const startSaved = async ({ directory, scriptDirectory, sessionId, name, args }: { directory: string; scriptDirectory?: string | undefined; sessionId?: string | null | undefined; name: string; args?: unknown }) => {
    await assertEnabled();
    if (!directory) throw new OpenChamberControlError('directory is required', 400);
    if (!asNonEmptyString(name)) throw new OpenChamberControlError('name is required: a saved workflow', 400);
    const owner = asNonEmptyString(sessionId) ?? await agentSessions.createSession({ directory, title: name });
    const proposed = await propose({ name, args }, { sessionId: owner, directory, scriptDirectory: scriptDirectory ?? directory }, { origin: 'panel' });
    await approve({ runId: proposed.runId });
    return { runId: proposed.runId, sessionId: owner };
  };

  const startTriggered = async ({ directory, script, args, trigger, note, savedName, argsLimit, readOnly }: TriggeredStart) => {
    await assertEnabled();
    const options: ProposeOptions = { approved: true, origin: 'panel', trigger, note, savedName };
    if (argsLimit) options.argsLimit = argsLimit;
    if (readOnly) options.readOnly = readOnly;
    const started = await propose({ script, args }, { sessionId: null, directory }, options);
    return { runId: started.runId };
  };

  const rerun = async ({ runId, scriptDirectory, args }: RunInput & { scriptDirectory?: string | undefined; args?: unknown }) => {
    await assertEnabled();
    const run = await requireRun(runId);
    if (run.round) throw new OpenChamberControlError('Start a new round from the coordinator', 409);
    if (run.state === 'running' || run.state === 'waiting' || run.state === 'awaiting-approval') {
      throw new OpenChamberControlError('The run is still open; stop it before running it again', 409);
    }
    const source = await readSavedSource(run, scriptDirectory ?? run.directory);
    const carriesTrigger = Boolean(run.trigger || run.fromTrigger);
    const storedTrigger = carriesTrigger && isPlainObject(run.args) ? run.args.trigger : undefined;
    const nextArgs = args === undefined ? run.args : (storedTrigger !== undefined && isPlainObject(args) ? { ...args, trigger: storedTrigger } : args);
    const options: ProposeOptions = { approved: true, origin: 'panel', note: `Started again from run ${run.id}`, ownerless: !run.parentSessionId };
    if (source) options.savedName = source.name;
    if (run.readOnly || (run.trigger?.kind === 'webhook' && webhooksForcedReadOnly())) options.readOnly = true;
    if (carriesTrigger) {
      options.fromTrigger = true;
      options.argsLimit = Math.max(MAX_ARGS_LENGTH, JSON.stringify(nextArgs ?? null).length);
    }
    const started = await propose(
      { script: source?.current ?? run.script, args: nextArgs },
      { sessionId: run.parentSessionId, directory: run.directory, scriptDirectory: scriptDirectory ?? run.directory },
      options,
    );
    return { runId: started.runId, sessionId: run.parentSessionId };
  };

  const openTriggeredRuns = async (key: string) => (await store.list())
    .filter((run) => run.trigger?.key === key && (run.state === 'running' || run.state === 'waiting' || run.state === 'awaiting-approval')).length;

  const save = async (input: WorkflowInput, { directory }: WorkflowScope) => {
    await assertEnabled();
    if (!directory) throw new OpenChamberControlError('workflow.save needs the session directory', 400);
    const script = asNonEmptyString(input.script);
    if (!script) throw new OpenChamberControlError('script is required', 400);
    const parsed = parse(script);
    const target = saved.pathOf(directory, parsed.meta.name);
    const exists = await fsPromises.access(target).then(() => true, () => false);
    if (exists && input.overwrite !== true) {
      throw new OpenChamberControlError(`${path.relative(directory, target)} exists; pass overwrite: true to replace it`, 409);
    }
    await fsPromises.mkdir(path.dirname(target), { recursive: true });
    await fsPromises.writeFile(target, script.endsWith('\n') ? script : `${script}\n`, 'utf8');
    return { name: parsed.meta.name, path: target, run: `workflow.run with name ${parsed.meta.name}` };
  };

  const listSaved = async ({ directory }: WorkflowScope) => {
    if (!directory) return { workflows: [] };
    const workflows = (await saved.list(directory)).map((file) => ('error' in file
      ? { name: file.name, error: file.error }
      : { name: file.name, description: file.parsed.meta.description, phases: plannedPhases(file.parsed), args: file.parsed.meta.args, triggers: file.parsed.meta.triggers, concurrency: file.parsed.meta.concurrency }));
    return { workflows };
  };

  let delivering: Promise<void> | null = null;
  let restored = Promise.resolve();
  const deliverPending = () => {
    delivering ??= restored
      .then(() => store.list())
      .then(async (runs) => {
        for (const run of runs) {
          if (run.report && !run.report.delivered && !active.has(run.id)) await deliverReport(run);
        }
      })
      .catch((error) => console.warn('[workflows] delivering pending reports failed:', error?.message ?? error))
      .finally(() => { delivering = null; });
    return delivering;
  };

  const ownedByLiveServer = (run: WorkflowRun) => Boolean(run.ownerPid && run.ownerPid !== pid && isProcessAlive(run.ownerPid));

  const ownerAlive = async (run: WorkflowRun) => {
    if (!ownedByLiveServer(run) || !run.ownerPid) return false;
    const startedAt = run.ownerStartedAt ? await readProcessStart(run.ownerPid) : null;
    if (run.ownerStartedAt && !startedAt) {
      console.warn(`[workflows] Cannot verify process start time for owner PID ${run.ownerPid} of run ${run.id}; preserving the live owner's run`);
    }
    if (run.ownerStartedAt && startedAt && startedAt !== run.ownerStartedAt) return false;
    console.info(`[workflows] Skipping run ${run.id}: owner PID ${run.ownerPid} is alive${!run.ownerStartedAt || !startedAt ? ' according to a PID-only check' : ' with matching process start time'}`);
    return true;
  };

  const interrupted = new Set<string>();

  const start = () => {
    restored = (async () => {
      for (const run of await store.list()) {
        if (run.state !== 'running' && run.state !== 'waiting') continue;
        try {
          if (await ownerAlive(run)) continue;
          if (run.state === 'waiting') {
            questions.showOpen(run);
            if (run.wakePending) interrupted.add(run.id);
          } else if (run.version === 1) {
            for (const agent of run.agents) {
              if (agent.state === 'running' || agent.state === 'queued') Object.assign(agent, { state: 'stopped', error: 'OpenChamber restarted' });
            }
            await settleRun(run, 'stopped', { error: 'OpenChamber restarted while the workflow ran.', resume: false });
          } else {
            questions.showOpen(run);
            interrupted.add(run.id);
          }
        } catch (error) {
          console.warn(`[workflows] could not recover run ${run.id}; completion report withheld:`, (hasErrorMessage(error) ? error.message : undefined) ?? error);
          announce(run, { immediate: true });
        }
      }
    })();
    return restored;
  };

  const resumeInterrupted = async () => {
    await restored;
    for (const run of await store.list()) {
      if ((run.state === 'running' || run.state === 'waiting') && !interrupted.has(run.id)) questions.showOpen(run);
    }
    for (const runId of [...interrupted]) {
      const run = await store.get(runId);
      if (!run || active.has(runId) || stopping.has(runId) || (run.state !== 'running' && !(run.state === 'waiting' && run.wakePending))) {
        interrupted.delete(runId);
        continue;
      }
      try {
        await engine.admit(run, { attempt: false, note: run.state === 'waiting' ? 'Answer received; the run continues' : 'OpenChamber restarted; the run continues where it was' });
        interrupted.delete(runId);
      } catch (error) {
        console.warn(`[workflows] could not resume run ${runId} after a restart:`, hasErrorMessage(error) ? error.message : error);
      }
    }
  };

  const answerQuestion = async ({ runId, key, choice, note }: RunInput & { key: string; choice?: unknown; note?: unknown }) => {
    const run = await requireRun(runId);
    if (run.state !== 'running' && run.state !== 'waiting') throw new OpenChamberControlError(`The run is ${run.state}; its questions are closed`, 409);
    if (stopping.has(run.id)) throw new OpenChamberControlError('The run is stopping; its questions are closed', 409);
    const execution = active.get(run.id);
    const parked = !execution && run.state === 'waiting';
    const value = await questions.answer(run, key, { choice, note }, parked);
    const waiter = execution?.askWaiters.get(key);
    if (execution && waiter) {
      execution.askWaiters.delete(key);
      waiter(value);
    } else if (parked) {
      try {
        await engine.admit(run, { attempt: false, note: 'Answer received; the run continues' });
      } catch (error) {
        interrupted.add(run.id);
        throw error;
      }
    }
    return { runId: run.id, state: run.state };
  };

  const executeAction = async (action: string, input: WorkflowInput, { sessionId, directory }: WorkflowScope) => {
    if (!sessionId) throw new OpenChamberControlError('Workflow actions need the calling session', 400);
    const scope = { sessionId, directory };
    switch (action) {
      case 'workflow.check': return check(input, scope);
      case 'workflow.run': return propose(input, scope, { approved: await startsWithoutApproval(sessionId) });
      case 'workflow.advance': {
        await assertEnabled();
        const run = await requireRun(input.runId, sessionId);
        const execution = active.get(run.id);
        if (!run.round || run.directory !== directory) throw new OpenChamberControlError('Expected a round in this directory', 403);
        if (run.state !== 'running') return { state: run.state, agents: [] };
        if (!execution?.round || execution.stopReason || execution.parkAs) {
          throw new OpenChamberControlError('Round unavailable', 503);
        }
        return execution.round.advance(input.args, postSynthetic, now());
      }
      case 'workflow.status': return status(input, scope);
      case 'workflow.result': return result(input, scope);
      case 'workflow.stop': return stop(input, scope);
      case 'workflow.resume': return resume(input, scope);
      case 'workflow.save': return save(input, scope);
      case 'workflow.answer': return answer(input, scope);
      case 'workflow.list': {
        await assertEnabled();
        return { ...(await listSaved(scope)), runs: (await list(scope)).map(({ id, name, state, createdAt }) => ({ runId: id, name, state, createdAt })) };
      }
      default: throw new OpenChamberControlError(`Unsupported workflow action: ${action}`, 400);
    }
  };

  return { executeAction, approve, decline, stop, resume, answer: answerQuestion, holdAnswer, receiveAgentTurn, pendingWorkflowNodes, remove, list, listByDirectory, listSaved, startSaved, startTriggered, rerun, openTriggeredRuns, saved, detail, agentDetail, start, deliverPending, resumeInterrupted, hasLiveRun: () => active.size > 0, hasRunnableWork, shutdown: engine.shutdown };
};

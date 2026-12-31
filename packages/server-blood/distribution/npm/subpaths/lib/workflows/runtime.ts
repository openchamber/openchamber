import crypto from 'node:crypto';
import { z } from 'zod';
import { binding } from '../../native.js';
import { MAX_AGENTS_PER_RUN, MAX_CONCURRENT_AGENTS } from '../../workflow-limits.js';
import { createMessageId } from '../dispatch-results/runtime.js';
import { parseNodeKey } from '../nodes/paths.js';
import { WORKFLOW_ANSWER_TOOL } from '../openchamber-control/actions.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { normalizeFolderPath } from '../openchamber-control/session-folders.js';
import { formatSyntheticConflictWarning, sendSyntheticWithConflictRecovery } from '../opencode/synthetic-conflict.js';
import { asNonEmptyString, isPlainObject, isString } from '../shared/guards.js';
import type { JsonValue } from '../shared/json-values.js';
import { isProcessAlive as isPidAlive } from '../shared/process-alive.js';
import { agentDirectory, agentTurnRequestId } from './agent-call.js';
import { WorkflowArgsError, applyWorkflowArgs } from './args.js';
import { hasErrorMessage, hasErrorStatus, isAnswerWrapper } from './contracts.js';
import { createAgentRunner } from './engine/agent-runner.js';
import { createExecutionEngine, fileCarried } from './engine/execution.js';
import { createWorkflowQuestions } from './engine/questions.js';
import { reportText, summarizeRun, truncate } from './engine/report.js';
import { readRound, roundDescription } from './engine/round.js';
import { parseJsonAnswer, validateJsonSchema } from './json-schema.js';
import { readWorkflowProcessStart } from './process-owner.js';
import { createSavedWorkflows } from './saved.js';
import { WorkflowScriptError, parseWorkflowScript, plannedPhases } from './script.js';
import { isWorkflowRunId } from './store.js';
import type { WorkflowRun } from './store.js';
import { createWorkflowReplies } from './webhooks/reply.js';
import type * as API from '../../../contracts/lib/workflows/runtime.js';
import type { AnswerSlot, DeliveredTurn, Ending, Execution, ProposeOptions, RunInput, TriggeredStart, WorkflowInput, WorkflowSchema, WorkflowScope } from '../../../contracts/lib/workflows/contracts.js';

export { MAX_AGENTS_PER_RUN, MAX_CONCURRENT_AGENTS };
export { lightenWorkflowRun, summarizeRun } from './engine/report.js';

const MAX_LOGS = 200;
const MAX_ARGS_LENGTH = 50_000;
const BROADCAST_THROTTLE_MS = 250;
const DELIVERY_ATTEMPTS = 4;
const DELIVERY_BASE_DELAY_MS = 2000;
const POLL_NOTE = 'Do not poll or wait for it: end your turn or carry on with other work.';

type State = WorkflowRun['state'];
interface Allowed {
  approve: 'awaiting-approval';
  decline: 'awaiting-approval';
  resume: State;
  remove: State;
  rerun: State;
  answer: 'running' | 'waiting';
}
type Action = keyof Allowed;
const refusal = binding<(run: WorkflowRun, action: Action, busy?: boolean) => { status: number; message: string } | null>('workflowRun.refusal');
const runnable = binding<(executions: Execution[], canContinue: (sessionId: string) => boolean) => boolean>('workflowRun.runnable');

const createRunId = () => `wf_${crypto.randomBytes(12).toString('base64url').replace(/[-_]/g, '').slice(0, 16).padEnd(16, '0')}`;
const unfinished = ({ state }: { state: string }) => state === 'running' || state === 'queued';
const open = ({ state }: WorkflowRun) => state === 'running' || state === 'waiting';
const reason = (error: Parameters<typeof String>[0]) => (hasErrorMessage(error) ? error.message : undefined) ?? error;

function refuse(message: string, status = 400): never { throw new OpenChamberControlError(message, status); }
function gate<Name extends Action>(run: WorkflowRun, action: Name, busy = false): asserts run is WorkflowRun & { state: Allowed[Name] } {
  const refused = refusal(run, action, busy);
  if (refused) refuse(refused.message, refused.status);
}
function readable<T>(read: () => T): T {
  try { return read(); } catch (error) {
    if (error instanceof WorkflowScriptError || error instanceof WorkflowArgsError) refuse(error.message);
    throw error;
  }
}
const parse = (script: string) => readable(() => parseWorkflowScript(script));

function answerCandidates(raw: WorkflowInput['answer'], schema: WorkflowSchema) {
  const candidates: unknown[] = [];
  if (schema?.type !== 'object' && isAnswerWrapper(raw) && Object.hasOwn(raw, 'value')) candidates.push(raw.value);
  const parsed = isString(raw) ? parseJsonAnswer(raw) : null;
  if (parsed) candidates.push(parsed.value);
  candidates.push(raw);
  return candidates;
}

function readArgs(raw: WorkflowInput['args'], limit = MAX_ARGS_LENGTH): JsonValue | undefined {
  if (raw === undefined) return undefined;
  let value = raw;
  if (isString(raw) && /^\s*[[{]/.test(raw)) {
    try { value = JSON.parse(raw); } catch { refuse('args must be an object; it arrived as a string that is not JSON'); }
  }
  const text = JSON.stringify(value);
  if (text === undefined) refuse('args must be JSON');
  if (text.length > limit) refuse(`args is ${text.length} characters as JSON; the limit is ${limit}`);
  return JSON.parse(text);
}

export const createWorkflowRuntime: typeof API.createWorkflowRuntime = ({
  store, agentSessions, postSynthetic, broadcast = () => {}, isEnabled = async () => true, startsWithoutApproval = async () => false,
  onQuestionChange = () => {}, onWorkChanged = () => {}, onTriggeredRunEnded = () => {}, webhooksForcedReadOnly = () => false,
  postWebhookReply = async () => { throw new Error('This server cannot post replies'); },
  fsPromises, path, now = Date.now, sleep = duration => new Promise(resolve => setTimeout(resolve, duration)),
  maxConcurrentAgents = MAX_CONCURRENT_AGENTS, maxAgentsPerRun = MAX_AGENTS_PER_RUN, pid = process.pid,
  isProcessAlive = isPidAlive, readProcessStart = readWorkflowProcessStart,
}) => {
  const active = new Map<string, Execution>();
  const answerSlots = new Map<string, AnswerSlot>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const removed = new Set<string>();
  const stopping = new Set<string>();
  const interrupted = new Set<string>();
  const uncommitted = new WeakSet<NonNullable<WorkflowRun['report']>>();
  const rotated = new WeakSet<NonNullable<WorkflowRun['report']>>();
  const saved = createSavedWorkflows({ fsPromises, path });

  function announce(run: WorkflowRun, { immediate = false }: { immediate?: boolean } = {}) {
    const send = () => {
      timers.delete(run.id);
      broadcast({ type: 'openchamber:workflow-run', properties: { run: summarizeRun(run) } }, run);
    };
    if (immediate) {
      clearTimeout(timers.get(run.id));
      return send();
    }
    if (timers.has(run.id)) return;
    const timer = setTimeout(send, BROADCAST_THROTTLE_MS);
    timer.unref?.();
    timers.set(run.id, timer);
  }
  function announceRemoval({ id, parentSessionId }: Pick<WorkflowRun, 'id' | 'parentSessionId'>) {
    clearTimeout(timers.get(id));
    timers.delete(id);
    broadcast({ type: 'openchamber:workflow-run-removed', properties: { runId: id, parentSessionId } });
  }
  async function saveRun(run: WorkflowRun) { for (const pruned of await store.save(run)) announceRemoval(pruned); }
  async function persist(run: WorkflowRun, options?: { immediate?: boolean }) {
    if (removed.has(run.id)) return;
    await saveRun(run).catch(() => refuse('Could not save workflow run', 500));
    if (!removed.has(run.id)) announce(run, options);
  }
  async function withRollback(run: WorkflowRun, transition: () => Promise<void>) {
    const before = { ...run };
    try {
      await transition();
    } catch (error) {
      if (!removed.has(run.id)) {
        for (const key of Object.keys(run)) if (!Object.hasOwn(before, key)) Reflect.deleteProperty(run, key);
        Object.assign(run, before);
        if (await store.get(run.id)) announce(run, { immediate: true });
      }
      throw error;
    }
  }
  function log(run: WorkflowRun, message: string, notify = true) {
    run.logs.push({ at: now(), message: truncate(message, 2000) });
    if (run.logs.length > MAX_LOGS) run.logs.splice(0, run.logs.length - MAX_LOGS);
    if (notify) announce(run);
  }

  async function assertEnabled() { if (!await isEnabled()) refuse('Workflows are turned off in OpenChamber settings', 403); }
  async function requireRun(runId: RunInput['runId'], parentSessionId?: string | null) {
    const id = asNonEmptyString(runId);
    if (!id || !isWorkflowRunId(id)) return refuse('runId is required: the id workflow.run answered');
    const run = await store.get(id);
    if (!run) return refuse(`No workflow run ${id}`, 404);
    if (parentSessionId && run.parentSessionId !== parentSessionId) return refuse(`Workflow run ${id} belongs to another session`, 403);
    return run;
  }
  async function readScript(input: WorkflowInput, directory?: string | null) {
    const name = asNonEmptyString(input.name);
    const script = asNonEmptyString(input.script);
    if (script && name) return refuse('Provide script or name, not both');
    if (script) return script;
    if (!name) return refuse('script is required, or name of a saved workflow');
    if (!directory) return refuse('A saved workflow needs the session directory');
    return saved.read(directory, name);
  }

  async function deliverReport(run: WorkflowRun) {
    const { report, parentSessionId } = run;
    if (!report || report.delivered || uncommitted.has(report) || !parentSessionId) return;
    const current = () => run.report === report && !report.delivered;
    const payload = {
      text: reportText(run), description: run.name, delivery: 'steer', resume: report.resume,
      metadata: { source: 'openchamber-workflow', runId: run.id, name: run.name, state: run.state },
    };
    const rotateId = async (conflicting: string) => {
      if (!current() || report.messageId !== conflicting) return null;
      const next = createMessageId(now());
      report.messageId = next;
      try { await persist(run, { immediate: true }); } catch (error) { report.messageId = conflicting; throw error; }
      if (!current()) return null;
      rotated.add(report);
      return next;
    };
    for (let attempt = 0; attempt < DELIVERY_ATTEMPTS; attempt += 1) {
      if (run.report !== report) return;
      try {
        const outcome = await sendSyntheticWithConflictRecovery(report.messageId, {
          now, isCurrent: current,
          send: id => postSynthetic(parentSessionId, { id, ...payload }),
          rotateId: rotated.has(report) ? undefined : rotateId,
          onConflict: event => console.warn(formatSyntheticConflictWarning('workflows', { sessionID: parentSessionId, entityId: run.id }, event)),
        });
        if (outcome === 'aborted') return;
      } catch (error) {
        if (!hasErrorStatus(error) || error.status !== 404) {
          console.warn(`[workflows] delivering the report of ${run.id} failed:`, reason(error));
          await sleep(DELIVERY_BASE_DELAY_MS * 2 ** attempt);
          continue;
        }
      }
      if (!current()) return;
      report.delivered = true;
      await persist(run, { immediate: true }).catch(error =>
        console.warn(`[workflows] report ${report.messageId} of ${run.id} was delivered but its marker was not saved:`, error.message));
      return;
    }
  }

  async function settleRun(run: WorkflowRun, state: Ending['state'], { error, result, resume }: Omit<Ending, 'state'>) {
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
    uncommitted.add(report);
    run.report = report;
    await persist(run, { immediate: true });
    uncommitted.delete(report);
  }

  async function answerSchema(input: WorkflowInput, { sessionId }: { sessionId: string }) {
    const slot = answerSlots.get(sessionId);
    if (!slot) return refuse(`${WORKFLOW_ANSWER_TOOL} is only for a workflow agent whose prompt asks for a schema answer`, 403);
    if (input.answer === undefined) return refuse('answer is required: your answer as a JSON object');
    const candidates = answerCandidates(input.answer, slot.schema);
    const value = candidates.find(candidate => !validateJsonSchema(slot.schema, candidate));
    if (value === undefined) {
      return refuse(`The answer does not match the schema: ${validateJsonSchema(slot.schema, candidates[0])}. Fix it and call ${WORKFLOW_ANSWER_TOOL} again.`);
    }
    if (slot.saveAnswer) {
      const json = z.json().safeParse(value);
      if (!json.success) return refuse('The answer must be a JSON value');
      await slot.saveAnswer(json.data);
    }
    Object.assign(slot, { submitted: true, value });
    slot.onSubmit?.();
    return { accepted: true, note: 'Accepted as your answer. End your turn now; nothing else you write is read.' };
  }
  function holdAnswer(sessionId: string, slot: AnswerSlot) {
    answerSlots.set(sessionId, slot);
    return () => { if (answerSlots.get(sessionId) === slot) answerSlots.delete(sessionId); };
  }

  async function pendingWorkflowNodes() {
    const nodes = new Set<string>();
    for (const id of active.keys()) {
      const run = await store.get(id);
      for (const agent of run?.agents.filter(unfinished) ?? []) {
        const machine = run && parseNodeKey(agentDirectory(run, agent));
        if (machine) nodes.add(machine.nodeId);
      }
    }
    return nodes;
  }
  async function receiveAgentTurn({ runId, agentKey, nodeId, requestId, turn, outcome, usage }: DeliveredTurn) {
    const run = isWorkflowRunId(runId) ? await store.get(runId) : null;
    const record = run?.agents.find(agent => agent.key === agentKey);
    if (!run || !record || removed.has(runId) || parseNodeKey(agentDirectory(run, record))?.nodeId !== nodeId) return false;
    if (requestId && requestId !== agentTurnRequestId(run, record, record.turnAttempt ?? 1)) return false;
    if (record.delivered?.turn !== turn) {
      const previous = record.delivered;
      record.delivered = { turn, outcome, usage };
      try { await saveRun(run); } catch (error) { record.delivered = previous; throw error; }
      if (!removed.has(runId)) announce(run, { immediate: true });
    }
    agentSessions.takeTurn?.(nodeId, turn);
    return true;
  }

  async function stopParked(run: WorkflowRun, why: string) {
    const answer = () => ({ runId: run.id, state: run.state });
    if (stopping.has(run.id)) return answer();
    stopping.add(run.id);
    onWorkChanged();
    try {
      await Promise.allSettled(run.agents.filter(unfinished).map(async agent => {
        if (agent.sessionId) await agentSessions.interrupt(agentDirectory(run, agent), agent.sessionId);
        Object.assign(agent, { state: 'stopped', endedAt: now(), error: 'The run was stopped' });
      }));
      fileCarried(run);
      questions.hideOpen(run);
      await store.removeState(run.id);
      delete run.wakePending;
      await withRollback(run, () => settleRun(run, 'stopped', { error: why, resume: false }));
      await deliverReport(run);
    } finally {
      stopping.delete(run.id);
      onWorkChanged();
    }
    return answer();
  }

  const questions = createWorkflowQuestions({ persist, announce, log, now, onQuestionChange });
  const engine = createExecutionEngine({
    store, active, agentSessions, questions, persist, withRollback, announce, log, settleRun, deliverReport, stopParked,
    runAgent: createAgentRunner({ agentSessions, answerSlots, persist, announce, log, now, maxAgentsPerRun }),
    reply: createWorkflowReplies({ post: postWebhookReply, forcedReadOnly: webhooksForcedReadOnly, persist, log, now }),
    parseBody: script => parseWorkflowScript(script, false),
    now, pid, readProcessStart, maxConcurrentAgents, onWorkChanged,
  });

  async function check(input: WorkflowInput, { directory }: WorkflowScope = {}) {
    await assertEnabled();
    const parsed = parse(await readScript(input, directory));
    return {
      name: parsed.meta.name, description: parsed.meta.description, phases: plannedPhases(parsed),
      limits: { concurrentAgents: maxConcurrentAgents, agentsPerRun: maxAgentsPerRun },
      round: input.roundPlan === undefined ? undefined : roundDescription(readRound(input.roundPlan, maxAgentsPerRun)),
    };
  }

  async function propose(input: WorkflowInput, { sessionId, directory, scriptDirectory = directory }: WorkflowScope, {
    approved = false, origin, trigger, note = 'Started without approval: OpenChamber settings let agents start workflow runs', argsLimit, readOnly,
    savedName = asNonEmptyString(input.name) ?? undefined, ownerless = false, fromTrigger = Boolean(trigger), argsMode = fromTrigger ? 'defaults' : 'check',
  }: ProposeOptions = {}) {
    await assertEnabled();
    if (!sessionId && !trigger && !ownerless) return refuse('workflow.run needs the calling session');
    if (!directory) return refuse('workflow.run needs the session directory');
    if (sessionId && [...active.values()].some(({ sessions }) => sessions.has(sessionId))) {
      return refuse('An agent of a workflow cannot start another workflow; do your piece of the work and answer', 403);
    }
    const script = await readScript(input, scriptDirectory);
    const parsed = parse(script);
    const { meta } = parsed;
    const { args: spec } = meta;
    const round = input.roundPlan === undefined ? undefined : readRound(input.roundPlan, maxAgentsPerRun);
    if (round && (!sessionId || trigger || origin || !input.script || parseNodeKey(directory))) {
      return refuse('A round requires an inline proposal from its owning session');
    }
    const phases = plannedPhases(parsed);
    const given = readArgs(input.args, argsLimit);
    const run: WorkflowRun = {
      version: store.version, id: createRunId(), parentSessionId: sessionId ?? null, directory, name: meta.name,
      description: round ? `${roundDescription(round)} ${meta.description}` : meta.description,
      round, phases, script,
      args: spec ? readable(() => applyWorkflowArgs(spec, given, argsMode)) : given,
      state: 'awaiting-approval', attempt: 0, agentsStarted: 0, createdAt: now(), currentPhase: null,
      agents: [], steps: [], questions: [], logs: [],
      ...(origin && { origin }), ...(trigger && { trigger }), ...(readOnly && { readOnly: true }),
      ...(savedName ? { savedName } : { inline: true }), ...(fromTrigger && { fromTrigger: true }),
    };
    if (approved) {
      log(run, note, false);
      await engine.admit(run, { attempt: true });
    } else {
      await persist(run, { immediate: true });
    }
    return {
      runId: run.id, state: run.state, name: run.name, phases: run.phases,
      note: approved
        ? `The run started without waiting for approval: the user allows that in OpenChamber settings. They see it in the chat and can stop it. The report arrives here as a message when the run ends. ${POLL_NOTE}`
        : `The user sees the plan in the chat and approves or declines it. The report arrives here as a message when the run ends, or a note if they decline. ${POLL_NOTE}`,
    };
  }

  async function approve({ runId }: RunInput) {
    await assertEnabled();
    const run = await requireRun(runId);
    gate(run, 'approve');
    await engine.admit(run, { attempt: true });
    return { runId: run.id, state: 'running' };
  }
  async function decline({ runId }: RunInput) {
    const run = await requireRun(runId);
    gate(run, 'decline');
    await withRollback(run, () => settleRun(run, 'declined', { resume: false }));
    await deliverReport(run);
    return { runId: run.id, state: run.state };
  }
  const ownedByLiveServer = ({ ownerPid }: WorkflowRun) => Boolean(ownerPid && ownerPid !== pid && isProcessAlive(ownerPid));
  async function stop({ runId }: RunInput, { sessionId }: WorkflowScope = {}) {
    const run = await requireRun(runId, sessionId);
    const why = `The ${sessionId ? 'agent' : 'user'} stopped the workflow.`;
    const execution = active.get(run.id);
    if (execution) {
      execution.stopReason ??= why;
      onWorkChanged();
      execution.sandbox?.terminate();
      return { runId: run.id, state: 'stopping' };
    }
    if (run.state === 'awaiting-approval') return decline({ runId: run.id });
    if (run.state === 'waiting' || (run.state === 'running' && !ownedByLiveServer(run))) return stopParked(run, why);
    return refuse(`The run is ${run.state}, not running`, 409);
  }
  async function resume({ runId }: RunInput, { sessionId }: WorkflowScope = {}) {
    await assertEnabled();
    const run = await requireRun(runId, sessionId);
    gate(run, 'resume', active.has(run.id));
    const reused = run.agents.filter(agent => agent.state === 'completed').length;
    if (run.trigger?.kind === 'webhook' && webhooksForcedReadOnly()) run.readOnly = true;
    await engine.admit(run, { attempt: true });
    return { runId: run.id, state: 'running', reused };
  }
  async function remove({ runId }: RunInput) {
    const run = await requireRun(runId);
    gate(run, 'remove');
    removed.add(run.id);
    const { report } = run;
    delete run.report;
    try {
      await store.remove(run.id);
    } catch (error) {
      removed.delete(run.id);
      if (report) run.report = report;
      throw error;
    }
    announceRemoval(run);
    return { runId: run.id, removed: true };
  }

  async function savedSource(run: WorkflowRun, directory: string) {
    if (run.inline) return null;
    const name = run.savedName ?? run.name;
    try {
      return { name, current: await saved.read(directory, name) };
    } catch (error) {
      if (!(error instanceof OpenChamberControlError) || error.statusCode !== 404) throw error;
      return run.savedName ? { name, current: null } : null;
    }
  }
  async function detail({ runId, scriptDirectory }: RunInput & { scriptDirectory?: string | undefined }) {
    const run = await requireRun(runId);
    const directory = scriptDirectory ?? run.directory;
    const source = await savedSource(run, directory).catch(() => undefined);
    return {
      runId: run.id, logs: run.logs, script: run.script, args: run.args, result: run.result,
      saved: source && {
        name: source.name, path: path.relative(directory, saved.pathOf(directory, source.name)),
        status: source.current === null ? 'missing' : source.current.trim() === run.script.trim() ? 'same' : 'changed',
      },
      roundPlan: run.round?.plan,
    };
  }
  async function agentDetail({ runId, key }: RunInput & { key: string }) {
    const run = await requireRun(runId);
    const record = run.agents.find(agent => agent.key === key);
    if (!record) return refuse(`No agent ${key} in run ${run.id}`, 404);
    return { key: record.key, prompt: record.prompt, schema: record.schema, result: record.result, error: record.error };
  }
  async function result({ runId, agent }: WorkflowInput, { sessionId }: WorkflowScope = {}) {
    const run = await requireRun(runId, sessionId);
    const wanted = asNonEmptyString(agent);
    if (!wanted) return { runId: run.id, state: run.state, result: run.result, error: run.error };
    const record = run.agents.find(({ key, sessionId: id }) => key === wanted || id === wanted);
    if (!record) return refuse(`No agent ${wanted} in run ${run.id}; workflow.status lists their keys and session ids`, 404);
    return { runId: run.id, agent: {
      key: record.key, label: record.label, phase: record.phase, state: record.state, sessionId: record.sessionId,
      prompt: record.prompt, result: record.result, error: record.error,
    } };
  }
  const summaries = async (keep: (run: WorkflowRun) => boolean) => (await store.list()).filter(keep).map(summarizeRun);
  const list = ({ sessionId }: { sessionId: string }) => summaries(run => run.parentSessionId === sessionId);
  async function listByDirectory({ directories }: { directories: string[] }) {
    const wanted = new Set(directories.map(normalizeFolderPath));
    return summaries(run => wanted.has(normalizeFolderPath(run.directory)));
  }

  async function startSaved({ directory, scriptDirectory, sessionId, name, args }: { directory: string; scriptDirectory?: string | undefined; sessionId?: string | null | undefined; name: string; args?: unknown }) {
    await assertEnabled();
    if (!directory) return refuse('directory is required');
    if (!asNonEmptyString(name)) return refuse('name is required: a saved workflow');
    const owner = asNonEmptyString(sessionId) ?? await agentSessions.createSession({ directory, title: name });
    const { runId } = await propose({ name, args }, { sessionId: owner, directory, scriptDirectory: scriptDirectory ?? directory }, { origin: 'panel' });
    await approve({ runId });
    return { runId, sessionId: owner };
  }
  async function startTriggered({ directory, script, args, trigger, note, savedName, argsLimit, readOnly }: TriggeredStart) {
    await assertEnabled();
    const { runId } = await propose({ script, args }, { sessionId: null, directory }, {
      approved: true, origin: 'panel', trigger, note, savedName, ...(argsLimit && { argsLimit }), ...(readOnly && { readOnly }),
    });
    return { runId };
  }
  async function rerun({ runId, scriptDirectory, args }: RunInput & { scriptDirectory?: string | undefined; args?: unknown }) {
    await assertEnabled();
    const run = await requireRun(runId);
    gate(run, 'rerun');
    const directory = scriptDirectory ?? run.directory;
    const source = await savedSource(run, directory);
    const fromTrigger = Boolean(run.trigger || run.fromTrigger);
    const trigger = fromTrigger && isPlainObject(run.args) ? run.args.trigger : undefined;
    const given = args === undefined ? run.args : trigger !== undefined && isPlainObject(args) ? { ...args, trigger } : args;
    const started = await propose({ script: source?.current ?? run.script, args: given },
      { sessionId: run.parentSessionId, directory: run.directory, scriptDirectory: directory }, {
        approved: true, origin: 'panel', note: `Started again from run ${run.id}`, ownerless: !run.parentSessionId,
        ...(source && { savedName: source.name }),
        ...((run.readOnly || (run.trigger?.kind === 'webhook' && webhooksForcedReadOnly())) && { readOnly: true }),
        ...(fromTrigger && { fromTrigger, argsLimit: Math.max(MAX_ARGS_LENGTH, JSON.stringify(given ?? null).length) }),
      });
    return { runId: started.runId, sessionId: run.parentSessionId };
  }

  async function save(input: WorkflowInput, { directory }: WorkflowScope) {
    await assertEnabled();
    if (!directory) return refuse('workflow.save needs the session directory');
    const script = asNonEmptyString(input.script);
    if (!script) return refuse('script is required');
    const { name } = parse(script).meta;
    const target = saved.pathOf(directory, name);
    if (await fsPromises.access(target).then(() => true, () => false) && input.overwrite !== true) {
      return refuse(`${path.relative(directory, target)} exists; pass overwrite: true to replace it`, 409);
    }
    await fsPromises.mkdir(path.dirname(target), { recursive: true });
    await fsPromises.writeFile(target, script.endsWith('\n') ? script : `${script}\n`, 'utf8');
    return { name, path: target, run: `workflow.run with name ${name}` };
  }
  async function listSaved({ directory }: WorkflowScope) {
    const files = directory ? await saved.list(directory) : [];
    return { workflows: files.map(file => {
      if ('error' in file) return { name: file.name, error: file.error };
      const { description, args, triggers, concurrency } = file.parsed.meta;
      return { name: file.name, description, phases: plannedPhases(file.parsed), args, triggers, concurrency };
    }) };
  }

  let delivering: Promise<void> | null = null;
  let restored = Promise.resolve();
  function deliverPending() {
    delivering ??= restored.then(async () => {
      for (const run of await store.list()) {
        if (run.report && !run.report.delivered && !active.has(run.id)) await deliverReport(run);
      }
    }).catch(error => console.warn('[workflows] delivering pending reports failed:', error?.message ?? error))
      .finally(() => { delivering = null; });
    return delivering;
  }

  async function ownerAlive(run: WorkflowRun) {
    const { id, ownerPid, ownerStartedAt } = run;
    if (!ownedByLiveServer(run) || !ownerPid) return false;
    const startedAt = ownerStartedAt ? await readProcessStart(ownerPid) : null;
    if (ownerStartedAt && !startedAt) {
      console.warn(`[workflows] Cannot verify process start time for owner PID ${ownerPid} of run ${id}; preserving the live owner's run`);
    }
    if (startedAt && startedAt !== ownerStartedAt) return false;
    console.info(`[workflows] Skipping run ${id}: owner PID ${ownerPid} is alive${startedAt ? ' with matching process start time' : ' according to a PID-only check'}`);
    return true;
  }
  async function recover(run: WorkflowRun) {
    if (await ownerAlive(run)) return;
    if (run.state === 'running' && run.version === 1) {
      for (const agent of run.agents.filter(unfinished)) Object.assign(agent, { state: 'stopped', error: 'OpenChamber restarted' });
      return settleRun(run, 'stopped', { error: 'OpenChamber restarted while the workflow ran.', resume: false });
    }
    questions.showOpen(run);
    if (run.state === 'running' || run.wakePending) interrupted.add(run.id);
  }
  function start() {
    restored = (async () => {
      for (const run of await store.list()) {
        if (!open(run)) continue;
        await recover(run).catch(error => {
          console.warn(`[workflows] could not recover run ${run.id}; completion report withheld:`, reason(error));
          announce(run, { immediate: true });
        });
      }
    })();
    return restored;
  }
  const wakeNote = (run: WorkflowRun) => run.state === 'waiting' ? 'Answer received; the run continues' : 'OpenChamber restarted; the run continues where it was';
  async function resumeInterrupted() {
    await restored;
    for (const run of await store.list()) if (open(run) && !interrupted.has(run.id)) questions.showOpen(run);
    for (const id of [...interrupted]) {
      const run = await store.get(id);
      if (!run || active.has(id) || stopping.has(id) || (run.state !== 'running' && !(run.state === 'waiting' && run.wakePending))) {
        interrupted.delete(id);
        continue;
      }
      try {
        await engine.admit(run, { attempt: false, note: wakeNote(run) });
        interrupted.delete(id);
      } catch (error) {
        console.warn(`[workflows] could not resume run ${id} after a restart:`, hasErrorMessage(error) ? error.message : error);
      }
    }
  }

  async function answer({ runId, key, choice, note }: RunInput & { key: string; choice?: unknown; note?: unknown }) {
    const run = await requireRun(runId);
    gate(run, 'answer', stopping.has(run.id));
    const execution = active.get(run.id);
    const parked = !execution && run.state === 'waiting';
    const value = await questions.answer(run, key, { choice, note }, parked);
    const waiter = execution?.askWaiters.get(key);
    if (waiter) {
      execution?.askWaiters.delete(key);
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
  }

  async function advance(input: WorkflowInput, { sessionId, directory }: WorkflowScope) {
    await assertEnabled();
    const run = await requireRun(input.runId, sessionId);
    const execution = active.get(run.id);
    if (!run.round || run.directory !== directory) return refuse('Expected a round in this directory', 403);
    if (run.state !== 'running') return { state: run.state, agents: [] };
    if (!execution?.round || execution.stopReason || execution.parkAs) return refuse('Round unavailable', 503);
    return execution.round.advance(input.args, postSynthetic, now());
  }
  const executeAction: ReturnType<typeof API.createWorkflowRuntime>['executeAction'] = async (action, input, { sessionId, directory }) => {
    if (!sessionId) return refuse('Workflow actions need the calling session');
    const scope = { sessionId, directory };
    switch (action) {
      case 'workflow.check': return check(input, scope);
      case 'workflow.run': return propose(input, scope, { approved: await startsWithoutApproval(sessionId) });
      case 'workflow.advance': return advance(input, scope);
      case 'workflow.status': return summarizeRun(await requireRun(input.runId, sessionId));
      case 'workflow.result': return result(input, scope);
      case 'workflow.stop': return stop(input, scope);
      case 'workflow.resume': return resume(input, scope);
      case 'workflow.save': return save(input, scope);
      case 'workflow.answer': return answerSchema(input, scope);
      case 'workflow.list': {
        await assertEnabled();
        const listed = await listSaved(scope);
        return { ...listed, runs: (await list(scope)).map(({ id, name, state, createdAt }) => ({ runId: id, name, state, createdAt })) };
      }
      default: return refuse(`Unsupported workflow action: ${action}`);
    }
  };

  return {
    executeAction, approve, decline, stop, resume, answer, holdAnswer, receiveAgentTurn, pendingWorkflowNodes, remove, list, listByDirectory,
    listSaved, startSaved, startTriggered, rerun, saved, detail, agentDetail, start, deliverPending, resumeInterrupted,
    openTriggeredRuns: async key => (await store.list()).filter(run =>
      run.trigger?.key === key && (open(run) || run.state === 'awaiting-approval')).length,
    hasLiveRun: () => active.size > 0,
    hasRunnableWork: canContinue => stopping.size > 0 || engine.hasReportsInFlight() || runnable([...active.values()], canContinue),
    shutdown: engine.shutdown,
  };
};

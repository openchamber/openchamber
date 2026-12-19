import { z } from 'zod';

import { agentDirectory, seedCallNames } from '../agent-call.js';
import { WORKFLOW_PARKED } from '../agent-session.js';
import type { Ending, Execution, WorkflowCallActivity, WorkflowCallWork, WorkflowRuntimeOptions } from '../contracts.js';
import { createLimiter } from '../limiter.js';
import { runWorkflowSandbox } from '../sandbox.js';
import type { WorkflowScript } from '../script.js';
import type { WorkflowAgentCall, WorkflowAskCall, WorkflowReplyCall, WorkflowReplyResult, WorkflowStepReport } from '../sandbox.js';
import type { WorkflowAgent, WorkflowRun, WorkflowRunStore } from '../store.js';
import type { createWorkflowQuestions } from './questions.js';
import { createRoundQueue } from './round.js';

const PARK_DELAY_MS = 1_000;
const SHUTDOWN_PARK_MS = 3_000;

interface ExecutionEngineOptions {
  store: WorkflowRunStore;
  active: Map<string, Execution>;
  agentSessions: WorkflowRuntimeOptions['agentSessions'];
  questions: ReturnType<typeof createWorkflowQuestions>;
  runAgent: (run: WorkflowRun, execution: Execution, call: WorkflowAgentCall, reportWork: (state: WorkflowCallWork) => void) => Promise<WorkflowAgent['result']>;
  reply: (run: WorkflowRun, call: WorkflowReplyCall) => Promise<WorkflowReplyResult>;
  persist: (run: WorkflowRun, options?: { immediate?: boolean }) => Promise<void>;
  withRollback: (run: WorkflowRun, transition: () => Promise<void>) => Promise<void>;
  announce: (run: WorkflowRun, options?: { immediate?: boolean }) => void;
  log: (run: WorkflowRun, message: string, notify?: boolean) => void;
  settleRun: (run: WorkflowRun, state: Ending['state'], ending: Omit<Ending, 'state'>) => Promise<void>;
  deliverReport: (run: WorkflowRun) => Promise<void>;
  stopParked: (run: WorkflowRun, reason: string) => Promise<{ runId: string; state: WorkflowRun['state'] }>;
  parseBody: (script: string) => WorkflowScript;
  now: () => number;
  pid: number;
  readProcessStart: (pid: number) => Promise<string | null>;
  maxConcurrentAgents: number;
  onWorkChanged: () => void;
}

const byKey = <T extends { key: string }>(items: readonly T[]) => [...new Map(items.map((item) => [item.key, item])).values()];

const carryForward = (run: WorkflowRun): NonNullable<WorkflowRun['carried']> => ({
  agents: byKey([...run.carried?.agents ?? [], ...run.agents.filter((agent) => agent.state === 'completed')]),
  steps: byKey([...run.carried?.steps ?? [], ...run.steps.filter((step) => step.state === 'completed')]),
  questions: byKey([...run.carried?.questions ?? [], ...run.questions.filter((question) => question.answer)]),
});

export const fileCarried = (run: WorkflowRun) => {
  if (!run.carried) return;
  run.agents.push(...run.carried.agents);
  run.steps.push(...run.carried.steps);
  run.questions.push(...run.carried.questions);
  delete run.carried;
};

const stepResultSchema = z.json().catch(null);

const stepJournal = (run: WorkflowRun) => Object.fromEntries(
  [...run.steps, ...run.carried?.steps ?? []]
    .filter((step) => step.state === 'completed')
    .map((step) => [step.key, stepResultSchema.parse(step.result ?? null)]),
);

export const createExecutionEngine = (options: ExecutionEngineOptions) => {
  const { store, active, agentSessions, questions, runAgent, reply, persist, withRollback, announce, log, settleRun, deliverReport, now, pid, onWorkChanged } = options;
  let reportsInFlight = 0;

  const trackWork = async <T>(execution: Execution, run: (report: (state: WorkflowCallWork) => void) => Promise<T>) => {
    const call: WorkflowCallActivity = { state: 'local' };
    execution.callWork.add(call);
    onWorkChanged();
    try {
      return await run((state) => {
        call.state = state;
        onWorkChanged();
      });
    } finally {
      execution.callWork.delete(call);
      onWorkChanged();
    }
  };

  const recordStep = (run: WorkflowRun, report: WorkflowStepReport) => {
    const step = { ...report, state: report.error === undefined ? 'completed' as const : 'failed' as const };
    const index = run.steps.findIndex((candidate) => candidate.key === step.key);
    if (index === -1) run.steps.push(step);
    else run.steps[index] = step;
    if (step.state === 'failed') log(run, `Step ${step.name} failed: ${step.error}`, false);
    void persist(run).catch((error) => console.warn(`[workflows] step ${step.key} of ${run.id} could not be saved:`, error?.message ?? error));
  };

  const reuseStep = (run: WorkflowRun, key: string) => {
    if (run.steps.some((step) => step.key === key)) return;
    const carried = run.carried?.steps ?? [];
    const index = carried.findIndex((step) => step.key === key);
    if (index === -1) return;
    const [step] = carried.splice(index, 1);
    if (step) run.steps.push({ ...step, replayed: true });
    announce(run);
  };

  const park = async (run: WorkflowRun, execution: Execution, as: 'waiting' | 'running') => {
    if (execution.parkAs || execution.stopReason || !execution.sandbox) return false;
    if (as === 'waiting' && (execution.askWaiters.size === 0 || execution.inflight.size > 0)) return false;
    execution.parkAs = as;
    execution.parkedOn = new Set(execution.askWaiters.keys());
    onWorkChanged();
    if (await execution.sandbox.suspend()) return true;
    execution.parkAs = null;
    onWorkChanged();
    return false;
  };

  const scheduleParking = (run: WorkflowRun, execution: Execution) => {
    if (execution.parkTimer) clearTimeout(execution.parkTimer);
    execution.parkTimer = null;
    if (execution.askWaiters.size === 0 || execution.inflight.size > 0 || execution.stopReason) return;
    execution.parkTimer = setTimeout(() => {
      execution.parkTimer = null;
      void park(run, execution, 'waiting');
    }, PARK_DELAY_MS);
    execution.parkTimer.unref?.();
  };

  const parked = async (run: WorkflowRun, execution: Execution, state: Uint8Array) => {
    const as = execution.parkAs ?? 'running';
    execution.controller.abort(WORKFLOW_PARKED);
    try {
      await store.saveState(run.id, state);
    } catch (error) {
      console.warn(`[workflows] the state of parked run ${run.id} was not saved; it replays when it resumes:`, error instanceof Error ? error.message : error);
    }
    run.state = as;
    log(run, as === 'waiting'
      ? 'Parked until the question is answered'
      : 'OpenChamber shut down; the run continues when it starts again', false);
    await persist(run, { immediate: true }).catch((error) => {
      console.warn(`[workflows] parked run ${run.id} could not be saved:`, error?.message ?? error);
    });
    active.delete(run.id);
    onWorkChanged();
  };

  const track = <T>(run: WorkflowRun, execution: Execution, running: Promise<T>) => {
    execution.inflight.add(running);
    const settled = () => {
      execution.inflight.delete(running);
      scheduleParking(run, execution);
    };
    void running.then(settled, settled);
    return running;
  };

  const execute = async (run: WorkflowRun, execution: Execution, script: WorkflowScript, snapshot: Uint8Array | null) => {
    let ending: Ending;
    try {
      execution.sandbox = runWorkflowSandbox({
        body: script.body,
        typescript: script.typescript,
        source: run.script,
        args: run.args,
        runId: run.id,
        steps: stepJournal(run),
        snapshot,
        onNextJob: execution.round?.next,
        onAgent: (call) => track(run, execution, trackWork(execution, (report) => runAgent(run, execution, call, report))),
        onAsk: (call: WorkflowAskCall) => trackWork(execution, (report) => questions.ask(run, execution, call, () => {
          scheduleParking(run, execution);
          report('blocked');
        })),
        onReply: (call) => track(run, execution, trackWork(execution, () => reply(run, call))),
        onRunnableChange: (runnable) => {
          execution.runnable = runnable;
          onWorkChanged();
        },
        onStep: (step) => recordStep(run, step),
        onStepReused: (key) => reuseStep(run, key),
        onSnapshotRejected: (message) => log(run, `The saved run state does not fit this version of OpenChamber (${message}); the script replays from the start and reuses what it already did`),
        onPhase: (title) => {
          run.currentPhase = title;
          if (!run.phases.includes(title)) run.phases.push(title);
          announce(run);
        },
        onLog: (message) => log(run, message),
        onTiming: (message) => log(run, message, false),
      });
      if (execution.stopReason) execution.sandbox.terminate();
      const end = await execution.sandbox.result.catch((error) => error);
      if (end && end.kind === 'suspended') {
        await parked(run, execution, end.state);
        if (execution.stopReason) return void await options.stopParked(run, execution.stopReason);
        if (execution.parkAs === 'waiting') await resumeIfAnswered(run, execution);
        return;
      }
      ending = end && end.kind === 'done'
        ? { state: 'completed', result: end.value, resume: true }
        : end?.stopped
          ? { state: 'stopped', error: execution.stopReason ?? 'The user stopped the workflow.', resume: false }
          : { state: 'failed', error: end instanceof Error ? end.message : String(end), resume: true };
    } catch (error) {
      ending = { state: 'failed', error: error instanceof Error ? error.message : String(error), resume: true };
    }

    try {
      execution.runnable = true;
      onWorkChanged();
      if (execution.parkTimer) clearTimeout(execution.parkTimer);
      execution.controller.abort();
      await Promise.allSettled([...execution.sessions].map((sessionId) => agentSessions.interrupt(agentDirectory(run, run.agents.find((agent) => agent.sessionId === sessionId)), sessionId)));
      await Promise.allSettled([...execution.inflight]);
      fileCarried(run);
      questions.hideOpen(run);
      await store.removeState(run.id);
      await settleRun(run, ending.state, ending);
      reportsInFlight += 1;
    } catch (error) {
      console.warn(`[workflows] run ${run.id} ended; completion report withheld:`, error instanceof Error ? error.message : error);
      log(run, 'Could not save workflow completion; completion report withheld.');
      announce(run, { immediate: true });
      return;
    } finally {
      active.delete(run.id);
      onWorkChanged();
    }
    try {
      await deliverReport(run);
    } finally {
      reportsInFlight -= 1;
      onWorkChanged();
    }
  };

  const admit = async (run: WorkflowRun, { attempt, note = '' }: { attempt: boolean; note?: string }) => {
    const body = options.parseBody(run.script);
    const execution: Execution = {
      round: run.round ? createRoundQueue(run, persist) : undefined,
      controller: new AbortController(),
      limiter: createLimiter(options.maxConcurrentAgents),
      sessions: new Set(),
      inflight: new Set(),
      runnable: true,
      callWork: new Set(),
      calls: new Map(),
      named: new Map(),
      askWaiters: new Map(),
      stopReason: null,
      parkAs: null,
      parkedOn: new Set(),
      parkTimer: null,
      sandbox: null,
      finished: null,
    };
    if (!attempt) seedCallNames(execution.named, run.agents);
    active.set(run.id, execution);
    onWorkChanged();
    let snapshot: Uint8Array | null = null;
    try {
      await withRollback(run, async () => {
        if (attempt) {
          const carried = carryForward(run);
          Object.assign(run, { version: store.version, state: 'running', attempt: run.attempt + 1, startedAt: now(), agents: [], steps: [], questions: [], carried, logs: [...run.logs], currentPhase: null, ownerPid: pid });
          delete run.endedAt;
          delete run.error;
          delete run.result;
          delete run.report;
          log(run, run.attempt === 1
            ? 'Run started'
            : `Attempt ${run.attempt} started; ${carried.agents.length} answers from earlier attempts can be reused`, false);
        } else {
          Object.assign(run, { state: 'running', logs: [...run.logs], ownerPid: pid });
          log(run, note, false);
        }
        delete run.ownerStartedAt;
        delete run.wakePending;
        const startedAt = await options.readProcessStart(pid);
        if (startedAt) run.ownerStartedAt = startedAt;
        else console.warn(`[workflows] Cannot read process start time for owner PID ${pid}; run ${run.id} uses PID-only recovery`);
        await persist(run, { immediate: true });
      });
      if (attempt) await store.removeState(run.id);
      else snapshot = await store.takeState(run.id);
    } catch (error) {
      active.delete(run.id);
      onWorkChanged();
      throw error;
    }
    execution.finished = execute(run, execution, body, snapshot).catch((error) => {
      console.warn(`[workflows] run ${run.id} ended with an internal error:`, error?.message ?? error);
    });
  };

  const resumeIfAnswered = async (run: WorkflowRun, execution: Execution) => {
    const answered = [...execution.parkedOn].some((key) => run.questions.find((question) => question.key === key)?.answer);
    if ((answered || execution.inflight.size > 0) && !active.has(run.id)) {
      await admit(run, { attempt: false, note: 'Answer received; the run continues' }).catch((error) => {
        console.warn(`[workflows] could not wake run ${run.id}:`, error?.message ?? error);
      });
    }
  };

  const shutdown = async () => {
    await Promise.allSettled([...active.entries()].map(async ([runId, execution]) => {
      const run = await store.get(runId);
      if (!run) return;
      const parking = park(run, execution, 'running').then((suspended) => (suspended ? execution.finished : undefined));
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<void>((resolve) => { timer = setTimeout(resolve, SHUTDOWN_PARK_MS); });
      await Promise.race([parking, late]);
      clearTimeout(timer);
    }));
    await store.flush();
  };

  return { admit, shutdown, hasReportsInFlight: () => reportsInFlight > 0 };
};

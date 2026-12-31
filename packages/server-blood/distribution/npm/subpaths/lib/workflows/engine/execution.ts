import { z } from 'zod';
import { binding } from '../../../native.js';
import { agentDirectory, seedCallNames } from '../agent-call.js';
import { WORKFLOW_PARKED } from '../agent-session.js';
import { createLimiter } from '../limiter.js';
import { runWorkflowSandbox } from '../sandbox.js';
import type { WorkflowStepReport } from '../../../../contracts/lib/workflows/sandbox.js';
import type { WorkflowScript } from '../script.js';
import type { WorkflowRun } from '../store.js';
import { createRoundQueue } from './round.js';
import type * as API from '../../../../contracts/lib/workflows/engine/execution.js';
import type { Ending, Execution, WorkflowCallActivity, WorkflowCallWork } from '../../../../contracts/lib/workflows/contracts.js';
import type { JsonValue } from '../../shared/json-values.js';

const PARK_DELAY_MS = 1000;
const SHUTDOWN_PARK_MS = 3000;
type Step = WorkflowRun['steps'][number];
const file = binding<typeof API.fileCarried>('workflowRun.file');
export const fileCarried: typeof API.fileCarried = run => file(run);
const journal = binding<(run: WorkflowRun, parse: (value: Step['result']) => JsonValue) => Record<string, JsonValue>>('workflowRun.journal');
const addStep = binding<(run: WorkflowRun, step: WorkflowStepReport) => boolean>('workflowRun.step');
const takeStep = binding<(run: WorkflowRun, field: 'steps', key: string, remove: true) => Step | undefined>('workflowRun.carried');
const beginAttempt = binding<(run: WorkflowRun, version: number, now: number, pid: number) => number>('workflowRun.attempt');
const parkable = binding<(execution: Execution, as: 'waiting' | 'running') => boolean>('workflowRun.parkable');
const stored = z.json().catch(null);
const reason = (error: Parameters<typeof String>[0]) => error instanceof Error ? error.message : error;

export const createExecutionEngine: typeof API.createExecutionEngine = options => {
  const { store, active, agentSessions, questions, runAgent, reply, persist, withRollback, announce, log, settleRun, deliverReport, now, pid, onWorkChanged } = options;
  let reports = 0;

  async function trackWork<T>(execution: Execution, run: (report: (state: WorkflowCallWork) => void) => Promise<T>) {
    const call: WorkflowCallActivity = { state: 'local' };
    execution.callWork.add(call);
    onWorkChanged();
    try {
      return await run(state => {
        call.state = state;
        onWorkChanged();
      });
    } finally {
      execution.callWork.delete(call);
      onWorkChanged();
    }
  }

  function recordStep(run: WorkflowRun, step: WorkflowStepReport) {
    if (addStep(run, step)) log(run, `Step ${step.name} failed: ${step.error}`, false);
    void persist(run).catch(error => console.warn(`[workflows] step ${step.key} of ${run.id} could not be saved:`, error?.message ?? error));
  }
  function reuseStep(run: WorkflowRun, key: string) {
    if (run.steps.some(step => step.key === key)) return;
    const step = takeStep(run, 'steps', key, true);
    if (!step) return;
    run.steps.push({ ...step, replayed: true });
    announce(run);
  }

  async function park(execution: Execution, as: 'waiting' | 'running') {
    if (!execution.sandbox || !parkable(execution, as)) return false;
    execution.parkAs = as;
    execution.parkedOn = new Set(execution.askWaiters.keys());
    onWorkChanged();
    if (await execution.sandbox.suspend()) return true;
    execution.parkAs = null;
    onWorkChanged();
    return false;
  }
  function scheduleParking(execution: Execution) {
    if (execution.parkTimer) clearTimeout(execution.parkTimer);
    execution.parkTimer = null;
    if (!execution.askWaiters.size || execution.inflight.size || execution.stopReason) return;
    execution.parkTimer = setTimeout(() => {
      execution.parkTimer = null;
      void park(execution, 'waiting');
    }, PARK_DELAY_MS);
    execution.parkTimer.unref?.();
  }
  async function parked(run: WorkflowRun, execution: Execution, state: Uint8Array) {
    const as = execution.parkAs ?? 'running';
    execution.controller.abort(WORKFLOW_PARKED);
    await store.saveState(run.id, state).catch(error =>
      console.warn(`[workflows] the state of parked run ${run.id} was not saved; it replays when it resumes:`, reason(error)));
    run.state = as;
    log(run, as === 'waiting' ? 'Parked until the question is answered' : 'OpenChamber shut down; the run continues when it starts again', false);
    await persist(run, { immediate: true }).catch(error => console.warn(`[workflows] parked run ${run.id} could not be saved:`, error?.message ?? error));
    active.delete(run.id);
    onWorkChanged();
  }
  function track<T>(execution: Execution, running: Promise<T>) {
    execution.inflight.add(running);
    const settled = () => {
      execution.inflight.delete(running);
      scheduleParking(execution);
    };
    void running.then(settled, settled);
    return running;
  }

  function launch(run: WorkflowRun, execution: Execution, script: WorkflowScript, snapshot: Uint8Array | null) {
    return runWorkflowSandbox({
      body: script.body, typescript: script.typescript, source: run.script, args: run.args, runId: run.id,
      steps: journal(run, value => stored.parse(value)), snapshot,
      onNextJob: execution.round?.next,
      onAgent: call => track(execution, trackWork(execution, report => runAgent(run, execution, call, report))),
      onAsk: call => trackWork(execution, report => questions.ask(run, execution, call, () => {
        scheduleParking(execution);
        report('blocked');
      })),
      onReply: call => track(execution, trackWork(execution, () => reply(run, call))),
      onRunnableChange(runnable) {
        execution.runnable = runnable;
        onWorkChanged();
      },
      onStep: step => recordStep(run, step),
      onStepReused: key => reuseStep(run, key),
      onSnapshotRejected: message => log(run, `The saved run state does not fit this version of OpenChamber (${message}); the script replays from the start and reuses what it already did`),
      onPhase(title) {
        run.currentPhase = title;
        if (!run.phases.includes(title)) run.phases.push(title);
        announce(run);
      },
      onLog: message => log(run, message),
      onTiming: message => log(run, message, false),
    });
  }

  async function play(run: WorkflowRun, execution: Execution, script: WorkflowScript, snapshot: Uint8Array | null): Promise<Ending | null> {
    try {
      const sandbox = launch(run, execution, script, snapshot);
      execution.sandbox = sandbox;
      if (execution.stopReason) sandbox.terminate();
      const end = await sandbox.result.catch(error => error);
      if (end?.kind === 'suspended') {
        await parked(run, execution, end.state);
        if (execution.stopReason) await options.stopParked(run, execution.stopReason);
        else if (execution.parkAs === 'waiting') await resumeIfAnswered(run, execution);
        return null;
      }
      if (end?.kind === 'done') return { state: 'completed', result: end.value, resume: true };
      if (end?.stopped) return { state: 'stopped', error: execution.stopReason ?? 'The user stopped the workflow.', resume: false };
      return { state: 'failed', error: String(reason(end)), resume: true };
    } catch (error) {
      return { state: 'failed', error: String(reason(error)), resume: true };
    }
  }

  async function execute(run: WorkflowRun, execution: Execution, script: WorkflowScript, snapshot: Uint8Array | null) {
    const ending = await play(run, execution, script, snapshot);
    if (!ending) return;
    try {
      execution.runnable = true;
      onWorkChanged();
      if (execution.parkTimer) clearTimeout(execution.parkTimer);
      execution.controller.abort();
      await Promise.allSettled([...execution.sessions].map(sessionId =>
        agentSessions.interrupt(agentDirectory(run, run.agents.find(agent => agent.sessionId === sessionId)), sessionId)));
      await Promise.allSettled([...execution.inflight]);
      fileCarried(run);
      questions.hideOpen(run);
      await store.removeState(run.id);
      await settleRun(run, ending.state, ending);
      reports += 1;
    } catch (error) {
      console.warn(`[workflows] run ${run.id} ended; completion report withheld:`, reason(error));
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
      reports -= 1;
      onWorkChanged();
    }
  }

  const admit: ReturnType<typeof API.createExecutionEngine>['admit'] = async (run, { attempt, note = '' }) => {
    const script = options.parseBody(run.script);
    const execution: Execution = {
      round: run.round ? createRoundQueue(run, persist) : undefined,
      controller: new AbortController(), limiter: createLimiter(options.maxConcurrentAgents),
      sessions: new Set(), inflight: new Set(), callWork: new Set(), calls: new Map(), named: new Map(), askWaiters: new Map(),
      runnable: true, stopReason: null, parkAs: null, parkedOn: new Set(), parkTimer: null, sandbox: null, finished: null,
    };
    if (!attempt) seedCallNames(execution.named, run.agents);
    active.set(run.id, execution);
    onWorkChanged();
    let snapshot: Uint8Array | null = null;
    try {
      await withRollback(run, async () => {
        if (attempt) {
          const reusable = beginAttempt(run, store.version, now(), pid);
          log(run, run.attempt === 1 ? 'Run started' : `Attempt ${run.attempt} started; ${reusable} answers from earlier attempts can be reused`, false);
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
    execution.finished = execute(run, execution, script, snapshot).catch(error =>
      console.warn(`[workflows] run ${run.id} ended with an internal error:`, error?.message ?? error));
  };

  async function resumeIfAnswered(run: WorkflowRun, execution: Execution) {
    const answered = [...execution.parkedOn].some(key => run.questions.find(question => question.key === key)?.answer);
    if ((!answered && !execution.inflight.size) || active.has(run.id)) return;
    await admit(run, { attempt: false, note: 'Answer received; the run continues' }).catch(error =>
      console.warn(`[workflows] could not wake run ${run.id}:`, error?.message ?? error));
  }

  return {
    admit,
    hasReportsInFlight: () => reports > 0,
    async shutdown() {
      await Promise.allSettled([...active].map(async ([id, execution]) => {
        if (!await store.get(id)) return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const late = new Promise<void>(resolve => { timer = setTimeout(resolve, SHUTDOWN_PARK_MS); });
        await Promise.race([late, park(execution, 'running').then(suspended => suspended ? execution.finished : undefined)]);
        clearTimeout(timer);
      }));
      await store.flush();
    },
  };
};

import { parseNodeKey } from '../../nodes/paths.js';
import type { WorkflowAgentSessions } from '../contracts.js';
import type { AgentCancellation, WorkflowRunStore } from '../store.js';

const keyOf = ({ directory, requestId }: AgentCancellation) => `${requestId}:${directory}`;

export const mergeAgentCancellations = (previous: AgentCancellation[], added: AgentCancellation[]) =>
  [...new Map([...previous, ...added].map((entry) => [keyOf(entry), entry])).values()];

interface DeliveryJob {
  timer: ReturnType<typeof setTimeout> | null;
  requested: boolean;
}

export const createAdmissionCancellations = ({ store, cancel, known, retryMs }: {
  store: WorkflowRunStore;
  cancel: WorkflowAgentSessions['cancelAdmission'];
  known: WorkflowAgentSessions['admissionMachineKnown'];
  retryMs: number;
}) => {
  const scheduled = new Map<string, DeliveryJob>();
  let closed = false;

  const deliver = async (runId: string, job: DeliveryJob) => {
    const run = await store.get(runId);
    const pending = run?.pendingAgentCancellations;
    if (scheduled.get(runId) !== job || !cancel || !run || !pending?.length) return false;
    const cleared = new Set<string>();
    const abandoned: AgentCancellation[] = [];
    await Promise.allSettled(pending.map(async (entry) => {
      const registered = await known?.(entry.directory);
      if (scheduled.get(runId) !== job) return;
      if (registered === false) abandoned.push(entry);
      else await cancel(entry.directory, entry.requestId);
      cleared.add(keyOf(entry));
    }));
    if (scheduled.get(runId) !== job) return false;
    if (cleared.size === 0) return true;

    const current = run.pendingAgentCancellations ?? [];
    const remaining = current.filter((entry) => !cleared.has(keyOf(entry)));
    if (remaining.length > 0) run.pendingAgentCancellations = remaining;
    else delete run.pendingAgentCancellations;
    try {
      await store.save(run);
    } catch (error) {
      run.pendingAgentCancellations = mergeAgentCancellations(run.pendingAgentCancellations ?? [], current);
      throw error;
    }
    for (const entry of abandoned) {
      const nodeId = parseNodeKey(entry.directory)?.nodeId;
      console.warn(`[workflows] abandoned cancellation for ${runId}: machine ${nodeId ?? '(unknown)'} is no longer registered`);
    }
    return Boolean(run.pendingAgentCancellations?.length);
  };

  const schedule = (runId: string, delay = 0) => {
    if (closed || !cancel) return;
    const previous = scheduled.get(runId);
    if (previous) {
      if (previous.timer === null) previous.requested = true;
      return;
    }
    const job: DeliveryJob = { timer: null, requested: false };
    job.timer = setTimeout(() => {
      job.timer = null;
      void deliver(runId, job).catch((error) => {
        console.warn(`[workflows] could not save cancellation progress for ${runId}:`, error instanceof Error ? error.message : error);
        return true;
      }).then((again) => {
        if (scheduled.get(runId) !== job) return;
        scheduled.delete(runId);
        if (again || job.requested) schedule(runId, retryMs);
      });
    }, delay);
    job.timer.unref?.();
    scheduled.set(runId, job);
  };

  const forget = (runId: string) => {
    const timer = scheduled.get(runId)?.timer;
    if (timer) clearTimeout(timer);
    scheduled.delete(runId);
  };

  const close = () => {
    closed = true;
    for (const runId of scheduled.keys()) forget(runId);
  };

  return { schedule, forget, close };
};

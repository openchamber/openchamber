import { z } from 'zod';
import { isRunningJob, type RunningSessionJob, type SessionActivityProbe } from '../opencode/session-activity.js';
import type { JsonValue } from '../event-stream/contracts.js';

const updateSchema = z.object({ data: z.object({ info: z.object({
  id: z.string(), sessionID: z.string(), status: z.string(), kind: z.enum(['shell', 'image', 'video', 'codemode']),
  time: z.object({ started: z.number() }),
}) }) });
type Job = Pick<RunningSessionJob, 'id' | 'sessionID' | 'kind' | 'startedAt'>;
interface Options {
  probe: SessionActivityProbe;
  ownerOf: (key: string) => string | null;
  update: (key: string, owner: string | null) => void;
  changedOverview?: ((owner: string) => void) | undefined;
}
export function trackBackground({ probe, ownerOf, update, changedOverview }: Options) {
  const jobs = new Map<string, Job>();
  const running = new Map<string, string>();
  const unavailable = new Set<string>();
  let recovery: Set<string> | undefined;
  let known = false;
  let retry = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const reconcile = () => {
    const next = new Map<string, string>();
    for (const job of jobs.values()) {
      if (!isRunningJob({ ...job, status: 'running' }, Date.now())) {
        jobs.delete(job.id);
        continue;
      }
      const owner = ownerOf(job.sessionID);
      if (owner) next.set(job.sessionID, owner);
    }
    for (const [key, owner] of next) if (running.get(key) !== owner) update(`job:${key}`, owner);
    for (const key of running.keys()) if (!next.has(key)) update(`job:${key}`, null);
    running.clear();
    for (const [key, owner] of next) running.set(key, owner);
    if (!running.size && !retry) {
      clearTimeout(timer);
      timer = undefined;
    } else if (!timer) {
      timer = setTimeout(() => { timer = undefined; void recover(); }, 60_000);
      timer.unref?.();
    }
  };
  const recover = async () => {
    const changed = new Set<string>();
    recovery = changed;
    const listed = await probe.fetchAllRunningBackgroundJobs().catch(() => null);
    if (recovery !== changed) return;
    recovery = undefined;
    known = Boolean(listed);
    retry = listed === null;
    if (retry) {
      clearTimeout(timer);
      timer = undefined;
    }
    for (const id of jobs.keys()) if (!id.includes(':') && !changed.has(id)) jobs.delete(id);
    for (const job of listed ?? []) {
      if (job.kind !== 'subagent' && !changed.has(job.id) && ownerOf(job.sessionID)) jobs.set(job.id, job);
    }
    reconcile();
  };
  const observe = (payload: JsonValue, node?: string) => {
    const job = updateSchema.safeParse(payload).data?.data.info;
    if (!job) return;
    const id = node ? `${node}:${job.id}` : job.id;
    const sessionID = node ? `${node}:${job.sessionID}` : job.sessionID;
    const previous = running.get(sessionID);
    recovery?.add(id);
    if (job.status === 'running' && ownerOf(sessionID)) jobs.set(id, { id, sessionID, kind: job.kind, startedAt: job.time.started });
    else jobs.delete(id);
    reconcile();
    if (node && previous && running.get(sessionID) === previous) changedOverview?.(previous);
  };
  const drop = (node: string) => {
    for (const job of jobs.values()) if (job.id.startsWith(`${node}:`)) {
      const owner = running.get(job.sessionID);
      if (owner) unavailable.add(owner);
      jobs.delete(job.id);
    }
    reconcile();
  };
  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
    recovery = undefined;
    known = false;
    retry = false;
    jobs.clear();
    running.clear();
    unavailable.clear();
  };
  const snapshot = (owner: string) => ({
    observedBackgroundOwners: [...running.values()].filter((value) => value === owner).length,
    localJobSnapshot: known ? 'known' : 'unknown', remoteJobs: unavailable.has(owner) ? 'unknown' : 'observed events only',
  });
  const remoteWait = (keys: ReadonlySet<string>, since: number) => {
    let image = false;
    for (const job of jobs.values()) {
      if (!keys.has(job.sessionID) || job.startedAt < since) continue;
      if (job.kind === 'shell') return 'shell';
      if (job.kind === 'image') image = true;
    }
    return image ? 'image' : undefined;
  };
  return { recover, observe, reconcile, drop, stop, snapshot, remoteWait };
}

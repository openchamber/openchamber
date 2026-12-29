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
  ownerOf: (key: string, track?: string) => string | null;
  untrack?: (key: string) => void;
  hasLeads?: () => boolean;
  update: (key: string, owner: string | null) => void;
  changedOverview?: ((owner: string) => void) | undefined;
  recheck?: (owner: string) => void;
}
export function trackBackground({ probe, ownerOf, update, changedOverview, recheck, untrack, hasLeads = () => true }: Options) {
  const jobs = new Map<string, Job>();
  const bySession = new Map<string, Set<string>>();
  const remove = (job: Job) => {
    jobs.delete(job.id);
    const ids = bySession.get(job.sessionID);
    ids?.delete(job.id);
    if (!ids?.size) {
      bySession.delete(job.sessionID);
      untrack?.(`job:${job.sessionID}`);
    }
  };
  const put = (job: Job) => {
    const ids = bySession.get(job.sessionID) ?? new Set<string>();
    ids.add(job.id);
    bySession.set(job.sessionID, ids);
    jobs.set(job.id, job);
  };
  const running = new Map<string, string>();
  const unavailable = new Map<string, { owners: Set<string>; timeout: ReturnType<typeof setTimeout> }>();
  const connected = (node: string) => {
    const gap = unavailable.get(node);
    if (!gap) return;
    clearTimeout(gap.timeout);
    unavailable.delete(node);
    for (const owner of gap.owners) recheck?.(owner);
  };
  let recovery: Set<string> | undefined;
  let known = false;
  let retry = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const reconcile = (only?: string) => {
    const now = Date.now();
    for (const key of only ? [only] : new Set([...running.keys(), ...bySession.keys()])) {
      for (const id of bySession.get(key) ?? []) {
        const job = jobs.get(id);
        if (job && !isRunningJob({ ...job, status: 'running' }, now)) remove(job);
      }
      const owner = bySession.has(key) ? ownerOf(key, `job:${key}`) : null;
      if (owner === (running.get(key) ?? null)) continue;
      if (owner) running.set(key, owner);
      else running.delete(key);
      update(`job:${key}`, owner);
    }
    if (!running.size && !retry) {
      clearTimeout(timer);
      timer = undefined;
    } else if (!timer) {
      timer = setTimeout(() => { timer = undefined; void recover(); }, 60_000);
      timer.unref?.();
    }
  };
  const recover = async () => {
    if (!hasLeads()) return;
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
    for (const job of jobs.values()) if (!job.id.includes(':') && !changed.has(job.id)) remove(job);
    for (const job of listed ?? []) {
      if (job.kind !== 'subagent' && !changed.has(job.id) && ownerOf(job.sessionID)) put(job);
    }
    reconcile();
  };
  const observe = (payload: JsonValue, node?: string) => {
    if (!hasLeads()) return;
    const job = updateSchema.safeParse(payload).data?.data.info;
    if (!job) return;
    const id = node ? `${node}:${job.id}` : job.id;
    const sessionID = node ? `${node}:${job.sessionID}` : job.sessionID;
    const previous = running.get(sessionID);
    recovery?.add(id);
    const existing = jobs.get(id);
    if (job.status === 'running' && ownerOf(sessionID)) put({ id, sessionID, kind: job.kind, startedAt: job.time.started });
    else if (existing) remove(existing);
    else if (!node) return;
    reconcile(sessionID);
    if (node) connected(node);
    if (node && previous && running.get(sessionID) === previous) changedOverview?.(previous);
  };
  const drop = (node: string) => {
    const owners = new Set<string>();
    for (const job of jobs.values()) if (job.id.startsWith(`${node}:`)) {
      const owner = running.get(job.sessionID);
      if (owner) owners.add(owner);
      remove(job);
    }
    if (owners.size) {
      const timeout = setTimeout(() => connected(node), 60_000);
      timeout.unref?.();
      unavailable.set(node, { owners, timeout });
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
    for (const key of bySession.keys()) untrack?.(`job:${key}`);
    bySession.clear();
    running.clear();
    for (const gap of unavailable.values()) clearTimeout(gap.timeout);
    unavailable.clear();
  };
  const snapshot = (owner: string) => ({
    observedBackgroundOwners: [...running.values()].filter((value) => value === owner).length,
    localJobSnapshot: known ? 'known' : 'unknown', remoteJobs: [...unavailable.values()].some(gap => gap.owners.has(owner)) ? 'unknown' : 'observed events only',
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
  return { recover, observe, reconcile, drop, connected, stop, snapshot, remoteWait };
}

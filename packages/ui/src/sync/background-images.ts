import { create } from 'zustand';
import { mediaJobLifetime, readMediaJobEnd, readMediaJobStart, type RunningMediaJob } from '@/lib/opencode/background-image';
import { traitsOf } from '@/lib/locations/traits';
import type { SyncEvent } from '@/lib/opencode/events';


type TrackedImageJob = RunningMediaJob & {
  inSpace: boolean;
};

type BackgroundImagesState = {
  byId: ReadonlyMap<string, TrackedImageJob>;
  sessionIds: ReadonlySet<string>;
  videoSessionIds: ReadonlySet<string>;
};

const EMPTY_SESSION_IDS: ReadonlySet<string> = new Set();
const MAX_TOUCHED = 500;

export const useBackgroundImagesStore = create<BackgroundImagesState>()(() => ({
  byId: new Map(),
  sessionIds: EMPTY_SESSION_IDS,
  videoSessionIds: EMPTY_SESSION_IDS,
}));

let revision = 0;
let generation = 0;
let readCount = 0;
let appliedRead = 0;
let expiryTimer: ReturnType<typeof setTimeout> | null = null;
const touchedAt = new Map<string, number>();
const ended = new Set<string>();
const endedKey = (sessionID: string, id: string): string => `${sessionID}\u0000${id}`;

const remember = (set: Set<string> | Map<string, number>, id: string): void => {
  if (set.size <= MAX_TOUCHED) return;
  const oldest = set.keys().next().value;
  if (oldest !== undefined && oldest !== id) set.delete(oldest);
};

const touch = (id: string): void => {
  revision += 1;
  touchedAt.delete(id);
  touchedAt.set(id, revision);
  remember(touchedAt, id);
};

const touchedSince = (id: string, since: number): boolean => (touchedAt.get(id) ?? 0) > since;

const sessionIdsOf = (byId: ReadonlyMap<string, TrackedImageJob>, previous: ReadonlySet<string>, videoOnly = false): ReadonlySet<string> => {
  const next = new Set<string>();
  for (const job of byId.values()) {
    if (!videoOnly || job.kind === 'video') next.add(job.sessionID);
  }
  const same = next.size === previous.size && [...next].every((id) => previous.has(id));
  return same ? previous : next;
};

const expiresAt = (job: RunningMediaJob): number => job.startedAt + mediaJobLifetime(job.kind);

const scheduleExpiry = (byId: ReadonlyMap<string, TrackedImageJob>): void => {
  if (expiryTimer) clearTimeout(expiryTimer);
  expiryTimer = null;
  let next = Infinity;
  for (const job of byId.values()) next = Math.min(next, expiresAt(job));
  if (next === Infinity) return;
  expiryTimer = setTimeout(() => {
    expiryTimer = null;
    const current = useBackgroundImagesStore.getState().byId;
    const now = Date.now();
    const kept = new Map([...current].filter(([, job]) => expiresAt(job) > now));
    if (kept.size === current.size) scheduleExpiry(current);
    else publish(kept);
  }, Math.max(0, next - Date.now()));
};

const publish = (byId: Map<string, TrackedImageJob>): void => {
  const state = useBackgroundImagesStore.getState();
  useBackgroundImagesStore.setState({
    byId, sessionIds: sessionIdsOf(byId, state.sessionIds),
    videoSessionIds: sessionIdsOf(byId, state.videoSessionIds, true),
  });
  scheduleExpiry(byId);
};

export const applyBackgroundImageEvents = (directory: string, payloads: readonly SyncEvent[]): void => {
  let draft: Map<string, TrackedImageJob> | null = null;
  const current = (): ReadonlyMap<string, TrackedImageJob> => draft ?? useBackgroundImagesStore.getState().byId;
  for (const payload of payloads) {
    if (payload.type === 'message.tool.transition') {
      const { transition, sessionID } = payload.properties;
      if (transition.kind !== 'success') continue;
      const started = readMediaJobStart(transition.metadata);
      if (!started || ended.has(endedKey(sessionID, started.id))) continue;
      const previous = current().get(started.id);
      if (previous && (previous.sessionID !== sessionID || previous.model || !started.model)) continue;
      touch(started.id);
      draft ??= new Map(current());
      draft.set(started.id, previous ? { ...previous, model: started.model }
        : { ...started, sessionID, startedAt: transition.end, inSpace: traitsOf(directory).ownServer });
      continue;
    }
    if (payload.type === 'media.job.updated' && payload.properties.job) {
      const { job } = payload.properties;
      if (ended.has(endedKey(job.sessionID, job.id)) || current().has(job.id)) continue;
      touch(job.id);
      draft ??= new Map(current());
      draft.set(job.id, { ...job, inSpace: traitsOf(directory).ownServer });
      continue;
    }
    const end = payload.type === 'media.job.updated'
      ? payload.properties
      : payload.type === 'message.updated' ? { id: readMediaJobEnd(payload.properties.info), sessionID: payload.properties.info.sessionID } : undefined;
    if (end?.id === undefined) continue;
    const tracked = current().get(end.id);
    if (tracked && tracked.sessionID !== end.sessionID) continue;
    touch(end.id);
    const key = endedKey(end.sessionID, end.id);
    ended.add(key);
    remember(ended, key);
    if (!tracked) continue;
    draft ??= new Map(current());
    draft.delete(end.id);
  }
  if (draft) publish(draft);
};

export const replaceImageJobs = (jobs: readonly RunningMediaJob[], since: number): void => {
  const state = useBackgroundImagesStore.getState();
  let draft: Map<string, TrackedImageJob> | null = null;
  const listed = new Set(jobs.map((job) => job.id));
  for (const [id, job] of state.byId) {
    if (job.inSpace || listed.has(id) || touchedSince(id, since)) continue;
    draft ??= new Map(state.byId);
    draft.delete(id);
  }
  for (const job of jobs) {
    if (touchedSince(job.id, since) || ended.has(endedKey(job.sessionID, job.id)) || state.byId.has(job.id)) continue;
    draft ??= new Map(state.byId);
    draft.set(job.id, { ...job, inSpace: false });
  }
  if (draft) publish(draft);
};

export const refreshBackgroundImages = async (
  listRunningMediaJobs: () => Promise<RunningMediaJob[] | null>,
): Promise<void> => {
  const startedGeneration = generation;
  const read = ++readCount;
  const since = revision;
  const jobs = await listRunningMediaJobs();
  if (jobs === null || startedGeneration !== generation || read < appliedRead) return;
  appliedRead = read;
  replaceImageJobs(jobs, since);
};

export const backgroundImageRevision = (): number => revision;

export const resetBackgroundImages = (): void => {
  generation += 1;
  revision = 0;
  touchedAt.clear();
  ended.clear();
  appliedRead = readCount;
  if (expiryTimer) clearTimeout(expiryTimer);
  expiryTimer = null;
  useBackgroundImagesStore.setState({ byId: new Map(), sessionIds: EMPTY_SESSION_IDS, videoSessionIds: EMPTY_SESSION_IDS });
};

export const backgroundImagesOfSessions = (
  byId: ReadonlyMap<string, TrackedImageJob>,
  sessionIds: ReadonlySet<string>,
): TrackedImageJob[] => {
  const jobs: TrackedImageJob[] = [];
  for (const job of byId.values()) {
    if (sessionIds.has(job.sessionID)) jobs.push(job);
  }
  return jobs.sort((left, right) => left.startedAt - right.startedAt || left.id.localeCompare(right.id));
};

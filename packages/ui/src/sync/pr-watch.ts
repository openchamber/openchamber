import { create } from 'zustand';
import { z } from 'zod';

const watchSchema = z.object({
  sessionID: z.string().min(1),
  directory: z.string().min(1),
  url: z.string().min(1),
  number: z.number(),
  title: z.string(),
  status: z.enum(['unknown', 'pending', 'passed', 'failed', 'open', 'waking']),
  startedAt: z.number(),
});

export type PrWatch = z.infer<typeof watchSchema>;

export const prWatchSnapshotSchema = z.object({ revision: z.number(), watches: z.array(watchSchema) });

export const prWatchUpdatedEventSchema = z.object({
  type: z.literal('openchamber:pr-watch.updated'),
  properties: z.object({
    revision: z.number(),
    sessionID: z.string().min(1),
    watch: watchSchema.nullable(),
    watches: z.array(watchSchema).optional(),
  }),
});

export type PrWatchUpdatedEvent = z.infer<typeof prWatchUpdatedEventSchema>;

type PrWatchState = {
  bySession: ReadonlyMap<string, readonly PrWatch[]>;
};

const NONE: ReadonlyMap<string, readonly PrWatch[]> = new Map();

export const usePrWatchStore = create<PrWatchState>(() => ({ bySession: NONE }));

const appliedRevisions = new Map<string, number>();
let snapshotRevision = -1;
const stopping = new Map<string, Map<string, PrWatch>>();

const publish = (next: Map<string, readonly PrWatch[]>): void => {
  usePrWatchStore.setState({ bySession: next.size === 0 ? NONE : next });
};

const hideStopping = (sessionID: string, watches: readonly PrWatch[]): readonly PrWatch[] => {
  const hidden = stopping.get(sessionID);
  if (!hidden) return watches;
  for (const [url, stopped] of hidden) {
    const listed = watches.find((watch) => watch.url === url && watch.startedAt === stopped.startedAt);
    if (listed) hidden.set(url, listed);
    else hidden.delete(url);
  }
  if (hidden.size === 0) stopping.delete(sessionID);
  return watches.filter((watch) => hidden.get(watch.url)?.startedAt !== watch.startedAt);
};

export const applyPrWatches = (revision: number, sessionID: string, listed: readonly PrWatch[]): void => {
  if (snapshotRevision > revision || (appliedRevisions.get(sessionID) ?? -1) > revision) return;
  appliedRevisions.set(sessionID, revision);
  const watches = hideStopping(sessionID, listed);
  const current = usePrWatchStore.getState().bySession;
  if (watches.length === 0 && !current.has(sessionID)) return;
  const next = new Map(current);
  if (watches.length > 0) next.set(sessionID, watches);
  else next.delete(sessionID);
  publish(next);
};

export const applyPrWatchSnapshot = (snapshot: z.infer<typeof prWatchSnapshotSchema>): void => {
  if (snapshotRevision > snapshot.revision) return;
  snapshotRevision = snapshot.revision;
  const isNewer = (sessionID: string) => (appliedRevisions.get(sessionID) ?? -1) > snapshot.revision;
  const next = new Map<string, readonly PrWatch[]>();
  for (const [sessionID, watches] of usePrWatchStore.getState().bySession) if (isNewer(sessionID)) next.set(sessionID, watches);
  for (const watch of snapshot.watches) {
    if (isNewer(watch.sessionID)) continue;
    appliedRevisions.set(watch.sessionID, snapshot.revision);
    next.set(watch.sessionID, [...(next.get(watch.sessionID) ?? []), watch]);
  }
  for (const sessionID of stopping.keys()) {
    if (isNewer(sessionID)) continue;
    const watches = hideStopping(sessionID, next.get(sessionID) ?? []);
    if (watches.length > 0) next.set(sessionID, watches);
    else next.delete(sessionID);
  }
  publish(next);
};

type TakenPrWatches = { sessionID: string; watches: readonly PrWatch[]; generation: number };

let generation = 0;

export const takePrWatches = (sessionID: string, url?: string): TakenPrWatches | undefined => {
  const current = usePrWatchStore.getState().bySession;
  const watches = current.get(sessionID) ?? [];
  const taken = watches.filter((watch) => url === undefined || watch.url === url);
  if (taken.length === 0) return undefined;
  const kept = watches.filter((watch) => !taken.includes(watch));
  const next = new Map(current);
  if (kept.length > 0) next.set(sessionID, kept);
  else next.delete(sessionID);
  publish(next);
  const hidden = stopping.get(sessionID) ?? new Map<string, PrWatch>();
  for (const watch of taken) hidden.set(watch.url, watch);
  stopping.set(sessionID, hidden);
  return { sessionID, watches: taken, generation };
};

export const restorePrWatches = (taken: TakenPrWatches): void => {
  const { sessionID } = taken;
  const hidden = stopping.get(sessionID);
  if (taken.generation !== generation || !hidden) return;
  const back = taken.watches.flatMap(({ url, startedAt }) => {
    const latest = hidden.get(url);
    if (latest?.startedAt !== startedAt) return [];
    hidden.delete(url);
    return [latest];
  });
  if (hidden.size === 0) stopping.delete(sessionID);
  if (back.length === 0) return;
  const current = usePrWatchStore.getState().bySession;
  const restored = [...(current.get(sessionID) ?? []), ...back].sort((left, right) => left.startedAt - right.startedAt);
  publish(new Map(current).set(sessionID, restored));
};

export const resetPrWatchesForRuntimeSwitch = (): void => {
  generation += 1;
  stopping.clear();
  appliedRevisions.clear();
  snapshotRevision = -1;
  publish(new Map());
};

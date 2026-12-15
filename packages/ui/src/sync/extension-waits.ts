import { create } from 'zustand';
import { z } from 'zod';

export const waitArgsSchema = z.object({
  minutes: z.number().optional().catch(undefined),
  url: z.string().optional().catch(undefined),
  code: z.string().optional().catch(undefined),
});

const waitSchema = z.object({
  waitId: z.string().min(1),
  sessionID: z.string().min(1),
  directory: z.string().min(1).nullable(),
  source: z.string().min(1),
  extension: z.string().min(1),
  title: z.string().min(1),
  label: z.string().min(1).nullable(),
  args: waitArgsSchema.optional().catch(undefined),
  startedAt: z.number(),
  status: z.enum(['waiting', 'waking']),
});

export type ExtensionWait = z.infer<typeof waitSchema>;

export const extensionWaitsSnapshotSchema = z.object({ revision: z.number(), waits: z.array(waitSchema) });

export const extensionWaitsUpdatedEventSchema = z.object({
  type: z.literal('openchamber:extension-waits.updated'),
  properties: z.object({ revision: z.number(), sessionID: z.string().min(1), waits: z.array(waitSchema) }),
});

export type ExtensionWaitsUpdatedEvent = z.infer<typeof extensionWaitsUpdatedEventSchema>;

type ExtensionWaitsState = {
  bySession: ReadonlyMap<string, readonly ExtensionWait[]>;
};

const NONE: ReadonlyMap<string, readonly ExtensionWait[]> = new Map();

export const useExtensionWaitsStore = create<ExtensionWaitsState>(() => ({ bySession: NONE }));

const appliedRevisions = new Map<string, number>();
let snapshotRevision = -1;
const stopping = new Map<string, Map<string, ExtensionWait>>();

const publish = (next: Map<string, readonly ExtensionWait[]>): void => {
  useExtensionWaitsStore.setState({ bySession: next.size === 0 ? NONE : next });
};

const hideStopping = (sessionID: string, waits: readonly ExtensionWait[]): readonly ExtensionWait[] => {
  const hidden = stopping.get(sessionID);
  if (!hidden) return waits;
  for (const waitId of hidden.keys()) {
    const listed = waits.find((wait) => wait.waitId === waitId);
    if (listed) hidden.set(waitId, listed);
    else hidden.delete(waitId);
  }
  if (hidden.size === 0) stopping.delete(sessionID);
  return waits.filter((wait) => !hidden.has(wait.waitId));
};

export const applyExtensionWaits = (revision: number, sessionID: string, listed: readonly ExtensionWait[]): void => {
  if (snapshotRevision > revision || (appliedRevisions.get(sessionID) ?? -1) > revision) return;
  appliedRevisions.set(sessionID, revision);
  const waits = hideStopping(sessionID, listed);
  const current = useExtensionWaitsStore.getState().bySession;
  if (waits.length === 0 && !current.has(sessionID)) return;
  const next = new Map(current);
  if (waits.length > 0) next.set(sessionID, waits);
  else next.delete(sessionID);
  publish(next);
};

export const applyExtensionWaitsSnapshot = (snapshot: z.infer<typeof extensionWaitsSnapshotSchema>): void => {
  if (snapshotRevision > snapshot.revision) return;
  snapshotRevision = snapshot.revision;
  const isNewer = (sessionID: string) => (appliedRevisions.get(sessionID) ?? -1) > snapshot.revision;
  const next = new Map<string, ExtensionWait[]>();
  for (const [sessionID, waits] of useExtensionWaitsStore.getState().bySession) if (isNewer(sessionID)) next.set(sessionID, [...waits]);
  for (const wait of snapshot.waits) {
    if (isNewer(wait.sessionID)) continue;
    appliedRevisions.set(wait.sessionID, snapshot.revision);
    next.set(wait.sessionID, [...(next.get(wait.sessionID) ?? []), wait]);
  }
  for (const sessionID of stopping.keys()) {
    if (isNewer(sessionID)) continue;
    const waits = hideStopping(sessionID, next.get(sessionID) ?? []);
    if (waits.length > 0) next.set(sessionID, [...waits]);
    else next.delete(sessionID);
  }
  publish(next);
};

type TakenExtensionWaits = { sessionID: string; waitIds: readonly string[]; generation: number };

let generation = 0;

export const takeExtensionWaits = (sessionID: string, waitId?: string): TakenExtensionWaits | undefined => {
  const current = useExtensionWaitsStore.getState().bySession;
  const waits = current.get(sessionID) ?? [];
  const taken = waits.filter((wait) => waitId === undefined || wait.waitId === waitId);
  if (taken.length === 0) return undefined;
  const kept = waits.filter((wait) => !taken.includes(wait));
  const next = new Map(current);
  if (kept.length > 0) next.set(sessionID, kept);
  else next.delete(sessionID);
  publish(next);
  const hidden = stopping.get(sessionID) ?? new Map<string, ExtensionWait>();
  for (const wait of taken) hidden.set(wait.waitId, wait);
  stopping.set(sessionID, hidden);
  return { sessionID, waitIds: taken.map((wait) => wait.waitId), generation };
};

export const restoreExtensionWaits = (taken: TakenExtensionWaits): void => {
  const hidden = stopping.get(taken.sessionID);
  if (taken.generation !== generation || !hidden) return;
  const back = taken.waitIds.flatMap((waitId) => hidden.get(waitId) ?? []);
  for (const waitId of taken.waitIds) hidden.delete(waitId);
  if (hidden.size === 0) stopping.delete(taken.sessionID);
  if (back.length === 0) return;
  const current = useExtensionWaitsStore.getState().bySession;
  const restored = [...(current.get(taken.sessionID) ?? []), ...back].sort((left, right) => left.startedAt - right.startedAt);
  publish(new Map(current).set(taken.sessionID, restored));
};

export const resetExtensionWaitsForRuntimeSwitch = (): void => {
  generation += 1;
  stopping.clear();
  appliedRevisions.clear();
  snapshotRevision = -1;
  publish(new Map());
};

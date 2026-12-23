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

const updateSchema = extensionWaitsSnapshotSchema.extend({ sessionID: z.string().min(1) });
export const extensionWaitsUpdatedEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('openchamber:extension-waits.updated'),
    properties: updateSchema.extend({ nodeId: z.never().optional() }),
  }),
  z.object({
    type: z.literal('openchamber:node-extension-waits.updated'),
    properties: updateSchema.extend({ nodeId: z.string().regex(/^[0-9a-f]{12}$/) }),
  }),
]);

export type ExtensionWaitsUpdatedEvent = z.infer<typeof extensionWaitsUpdatedEventSchema>;

type ExtensionWaitsState = {
  bySession: ReadonlyMap<string, readonly ExtensionWait[]>;
};

const NONE: ReadonlyMap<string, readonly ExtensionWait[]> = new Map();

export const useExtensionWaitsStore = create<ExtensionWaitsState>(() => ({ bySession: NONE }));

type WaitRevision = { readonly nodeId: string | undefined; readonly revision: number };
const appliedRevisions = new Map<string, WaitRevision>();
const snapshotRevisions = new Map<string | undefined, number>();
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

const accepts = (sessionID: string, { nodeId, revision }: WaitRevision) => {
  const current = appliedRevisions.get(sessionID);
  if (!current) return true;
  if (current.nodeId === nodeId) return current.revision <= revision;
  return nodeId === undefined;
};

export const applyExtensionWaits = (revision: number, sessionID: string, listed: readonly ExtensionWait[], nodeId?: string): void => {
  const update = { nodeId, revision };
  if ((snapshotRevisions.get(nodeId) ?? -1) >= revision || !accepts(sessionID, update)) return;
  appliedRevisions.set(sessionID, update);
  const waits = hideStopping(sessionID, listed);
  const current = useExtensionWaitsStore.getState().bySession;
  if (waits.length === 0 && !current.has(sessionID)) return;
  const next = new Map(current);
  if (waits.length > 0) next.set(sessionID, waits);
  else next.delete(sessionID);
  publish(next);
};

export const applyExtensionWaitsSnapshot = (snapshot: z.infer<typeof extensionWaitsSnapshotSchema>, nodeId?: string): void => {
  const { revision } = snapshot;
  if ((snapshotRevisions.get(nodeId) ?? -1) > revision) return;
  snapshotRevisions.set(nodeId, revision);
  const update = { nodeId, revision };
  const grouped = new Map<string, ExtensionWait[]>();
  for (const wait of snapshot.waits) {
    if (!accepts(wait.sessionID, update)) continue;
    const waits = grouped.get(wait.sessionID) ?? [];
    waits.push(wait);
    grouped.set(wait.sessionID, waits);
  }
  const next = new Map(useExtensionWaitsStore.getState().bySession);
  for (const [sessionID, applied] of appliedRevisions) {
    if (applied.nodeId !== nodeId || applied.revision > revision || grouped.has(sessionID)) continue;
    appliedRevisions.delete(sessionID);
    stopping.delete(sessionID);
    next.delete(sessionID);
  }
  for (const [sessionID, listed] of grouped) {
    appliedRevisions.set(sessionID, update);
    const waits = hideStopping(sessionID, listed);
    if (waits.length > 0) next.set(sessionID, waits);
    else next.delete(sessionID);
  }
  publish(next);
};

export const pruneNodeWaits = (keep: (sessionID: string, nodeId: string) => boolean): void => {
  let next: Map<string, readonly ExtensionWait[]> | undefined;
  for (const [sessionID, applied] of appliedRevisions) {
    if (!applied.nodeId || keep(sessionID, applied.nodeId)) continue;
    appliedRevisions.delete(sessionID);
    stopping.delete(sessionID);
    next ??= new Map(useExtensionWaitsStore.getState().bySession);
    next.delete(sessionID);
  }
  if (next) publish(next);
};

export const forgetNodeWaits = (nodeId: string): void => {
  snapshotRevisions.delete(nodeId);
  pruneNodeWaits((_, owner) => owner !== nodeId);
};

type TakenExtensionWaits = { sessionID: string; nodeId: string | undefined; waitIds: readonly string[]; generation: number };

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
  return { sessionID, nodeId: appliedRevisions.get(sessionID)?.nodeId, waitIds: taken.map((wait) => wait.waitId), generation };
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
  snapshotRevisions.clear();
  publish(new Map());
};

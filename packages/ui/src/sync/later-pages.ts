import { create } from 'zustand';
import { z } from 'zod';

const laterPageSchema = z.object({
  sessionID: z.string().min(1),
  callID: z.string().min(1),
  status: z.enum(['open', 'answered', 'declined', 'ui-not-drawn']),
  summary: z.string().optional(),
  data: z.json().optional().catch(undefined),
  undelivered: z.literal(true).optional().catch(undefined),
});

export type LaterPage = z.infer<typeof laterPageSchema>;

export const laterPagesSnapshotSchema = z.object({ revision: z.number(), pages: z.array(laterPageSchema) });

export const laterPagesUpdatedEventSchema = z.object({
  type: z.literal('openchamber:render-later.updated'),
  properties: z.object({ revision: z.number(), sessionID: z.string().min(1), pages: z.array(laterPageSchema) }),
});

export type LaterPagesUpdatedEvent = z.infer<typeof laterPagesUpdatedEventSchema>;

type LaterPagesRead = 'loading' | 'loaded' | 'failed';

type LaterPagesState = {
  bySession: ReadonlyMap<string, readonly LaterPage[]>;
  host: LaterPagesRead;
  machine: ReadonlyMap<string, LaterPagesRead>;
};

const NONE: ReadonlyMap<string, readonly LaterPage[]> = new Map();
const NO_READS: ReadonlyMap<string, LaterPagesRead> = new Map();
const NO_PAGES: readonly LaterPage[] = [];

const useLaterPagesStore = create<LaterPagesState>(() => ({ bySession: NONE, host: 'loading', machine: NO_READS }));

export const setLaterPagesHostRead = (read: LaterPagesRead): void => {
  if (read === 'loading' && useLaterPagesStore.getState().host === 'loaded') return;
  useLaterPagesStore.setState({ host: read });
};

export const setLaterPagesMachineRead = (sessionID: string, read: LaterPagesRead | null): void => {
  const current = useLaterPagesStore.getState().machine;
  if (current.get(sessionID) === (read ?? undefined) || (read === 'loading' && current.get(sessionID) === 'loaded')) return;
  const next = new Map(current);
  if (read) next.set(sessionID, read);
  else next.delete(sessionID);
  useLaterPagesStore.setState({ machine: next.size === 0 ? NO_READS : next });
};

const appliedRevisions = new Map<string, number>();
const remoteSessions = new Set<string>();
let snapshotRevision = -1;

const publish = (next: Map<string, readonly LaterPage[]>): void => {
  useLaterPagesStore.setState({ bySession: next.size === 0 ? NONE : next });
};

export const applyLaterPages = (revision: number, sessionID: string, pages: readonly LaterPage[], remote = false): void => {
  if ((!remote && snapshotRevision > revision) || (appliedRevisions.get(sessionID) ?? -1) > revision) return;
  if (remote) remoteSessions.add(sessionID);
  appliedRevisions.set(sessionID, revision);
  const current = useLaterPagesStore.getState().bySession;
  if (pages.length === 0 && !current.has(sessionID)) return;
  const next = new Map(current);
  if (pages.length > 0) next.set(sessionID, pages);
  else next.delete(sessionID);
  publish(next);
};

export const applyLaterPagesSnapshot = (snapshot: z.infer<typeof laterPagesSnapshotSchema>): void => {
  if (snapshotRevision > snapshot.revision) return;
  snapshotRevision = snapshot.revision;
  const isNewer = (sessionID: string) => remoteSessions.has(sessionID) || (appliedRevisions.get(sessionID) ?? -1) > snapshot.revision;
  const next = new Map<string, LaterPage[]>();
  for (const [sessionID, pages] of useLaterPagesStore.getState().bySession) if (isNewer(sessionID)) next.set(sessionID, [...pages]);
  for (const page of snapshot.pages) {
    if (isNewer(page.sessionID)) continue;
    appliedRevisions.set(page.sessionID, snapshot.revision);
    next.set(page.sessionID, [...(next.get(page.sessionID) ?? []), page]);
  }
  publish(next);
};

export const useLaterPage = (sessionID: string, callID: string): LaterPage | undefined => (
  useLaterPagesStore((state) => (sessionID ? state.bySession.get(sessionID)?.find((page) => page.callID === callID) : undefined))
);

export const useLaterPages = (sessionID: string): readonly LaterPage[] => (
  useLaterPagesStore((state) => (sessionID ? state.bySession.get(sessionID) : undefined) ?? NO_PAGES)
);

export const useLaterPagesRead = (sessionID: string, machine: boolean): LaterPagesRead => (
  useLaterPagesStore((state) => (machine ? state.machine.get(sessionID) ?? 'loading' : state.host))
);

export const resetLaterPagesForRuntimeSwitch = (): void => {
  remoteSessions.clear();
  appliedRevisions.clear();
  snapshotRevision = -1;
  useLaterPagesStore.setState({ host: 'loading', machine: NO_READS });
  publish(new Map());
};

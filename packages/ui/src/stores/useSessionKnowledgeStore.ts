import { create } from 'zustand';

import {
  fetchSessionKnowledgeSummary,
  forgetSessionKnowledgeSummaries,
  setSessionProjectContextPin,
  type SessionKnowledgeSummary,
  type SessionProjectContextPins,
} from '@/lib/sessionKnowledgeApi';
import { sessionKnowledgePinsKey } from '@/lib/sessionKnowledgePins';
import { getRuntimeKey } from '@/lib/runtime-switch';

export type SessionKnowledgeEntry = {
  status: 'loading' | 'ready' | 'failed';
  summary: SessionKnowledgeSummary | null;
  pinned: SessionProjectContextPins | null;
  pinsKey: string | null;
};

type SessionKnowledgeState = {
  entries: Record<string, SessionKnowledgeEntry>;
};

export const useSessionKnowledgeStore = create<SessionKnowledgeState>(() => ({ entries: {} }));

export const sessionKnowledgeKey = (directory: string | null, sessionId: string | null): string => (
  `${getRuntimeKey()}\u0000${directory ?? ''}\u0000${sessionId ?? ''}`
);

const revisions = new Map<string, number>();
let generation = 0;
const reads = new Map<string, { promise: Promise<void>; again: (pinsKey: string | null) => void }>();

const patchEntry = (key: string, patch: Partial<SessionKnowledgeEntry>): void => {
  useSessionKnowledgeStore.setState((state) => {
    const current: SessionKnowledgeEntry = state.entries[key] ?? { status: 'loading', summary: null, pinned: null, pinsKey: null };
    return { entries: { ...state.entries, [key]: { ...current, ...patch } } };
  });
};

const pinnedIn = (summary: SessionKnowledgeSummary): SessionProjectContextPins => ({
  notes: summary.notes.map((note) => note.id),
  plans: [...new Set([...summary.plans.map((plan) => plan.id), ...(summary.unreadablePlans ?? [])])],
});

const withHeldPlans = (summary: SessionKnowledgeSummary, held: SessionKnowledgeSummary | null): SessionKnowledgeSummary => {
  if (!summary.unreadablePlans?.length || !held) return summary;
  const unreadable = new Set(summary.unreadablePlans);
  return { ...summary, plans: [...summary.plans, ...held.plans.filter((plan) => unreadable.has(plan.id))] };
};

type LoadOptions = {
  force?: boolean;
  pinsKey?: string | null;
};

export const loadSessionKnowledge = (
  directory: string | null,
  sessionId: string | null,
  options: LoadOptions = {},
): Promise<void> => {
  const key = sessionKnowledgeKey(directory, sessionId);
  const running = reads.get(key);
  if (running) {
    if (options.force) running.again(options.pinsKey ?? null);
    return running.promise;
  }

  const runtimeKey = getRuntimeKey();
  const startedIn = generation;
  let force = options.force === true;
  let pinsKey = options.pinsKey ?? null;
  let again = false;
  patchEntry(key, { status: 'loading' });
  const promise = (async () => {
    for (;;) {
      const revision = revisions.get(key) ?? 0;
      const summary = await fetchSessionKnowledgeSummary(directory, sessionId, { force });
      if (startedIn !== generation || runtimeKey !== getRuntimeKey()) return;
      if (again || (revisions.get(key) ?? 0) !== revision) {
        again = false;
        force = true;
        continue;
      }
      if (!summary) {
        patchEntry(key, { status: 'failed' });
        return;
      }
      patchEntry(key, {
        status: summary.unreadablePlans?.length ? 'failed' : 'ready',
        summary: withHeldPlans(summary, useSessionKnowledgeStore.getState().entries[key]?.summary ?? null),
        pinned: pinnedIn(summary),
        pinsKey: pinsKey ?? sessionKnowledgePinsKey(pinnedIn(summary)),
      });
      return;
    }
  })().finally(() => {
    if (reads.get(key)?.promise === promise) reads.delete(key);
  });
  reads.set(key, {
    promise,
    again: (nextPinsKey) => {
      again = true;
      pinsKey = nextPinsKey ?? pinsKey;
    },
  });
  return promise;
};

const applyPins = (key: string, directory: string, sessionId: string, pinned: SessionProjectContextPins): void => {
  revisions.set(key, (revisions.get(key) ?? 0) + 1);
  const summary = useSessionKnowledgeStore.getState().entries[key]?.summary ?? null;
  const pinsKey = sessionKnowledgePinsKey(pinned);
  const noteIds = new Set(pinned.notes);
  const planIds = new Set(pinned.plans);
  const kept = summary && {
    ...summary,
    notes: summary.notes.filter((note) => noteIds.has(note.id)),
    plans: summary.plans.filter((plan) => planIds.has(plan.id)),
  };
  const patch: Partial<SessionKnowledgeEntry> = { pinned, pinsKey };
  if (kept) patch.summary = kept;
  patchEntry(key, patch);
  const complete = kept !== null && kept.notes.length === noteIds.size && kept.plans.length === planIds.size;
  if (!complete || reads.has(key)) void loadSessionKnowledge(directory, sessionId, { force: true, pinsKey });
};

export const writeSessionKnowledgePin = async (
  directory: string,
  sessionId: string,
  kind: 'note' | 'plan',
  id: string,
  pinned: boolean,
  copy?: { body: string; title: string },
): Promise<boolean> => {
  const key = sessionKnowledgeKey(directory, sessionId);
  const runtimeKey = getRuntimeKey();
  const startedIn = generation;
  const pins = await setSessionProjectContextPin(directory, sessionId, kind, id, pinned, copy);
  if (!pins) return false;
  if (startedIn === generation && runtimeKey === getRuntimeKey()) applyPins(key, directory, sessionId, pins);
  return true;
};

export const resetSessionKnowledge = (): void => {
  generation += 1;
  revisions.clear();
  reads.clear();
  forgetSessionKnowledgeSummaries();
  useSessionKnowledgeStore.setState({ entries: {} });
};

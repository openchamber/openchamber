import { cleanup, effect, signal, untracked, type Accessor } from "nsh";

import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { usePendingSessionRemovalStore } from "@/sync/session-optimistic-edits";

type HiddenRemovalsInput = {
  active: Accessor<readonly Session[]>;
  archived: Accessor<readonly Session[]>;
};

type Held = { wasArchived: boolean; timer: ReturnType<typeof setTimeout> };

const NATIVE_LIST_WAIT_MS = 5_000;
const NO_IDS: ReadonlySet<string> = new Set();

const archivedStateOf = (id: string): boolean | null => {
  const session = useGlobalSessionsStore.getState().entityById.get(id);
  return session ? Boolean(session.time?.archived) : null;
};

export function hiddenRemovals(input: HiddenRemovalsInput): Accessor<ReadonlySet<string>> {
  const startedArchived = new Map<string, boolean | null>();
  const held = new Map<string, Held>();
  let pending: ReadonlySet<string> = usePendingSessionRemovalStore.getState().ids;
  for (const id of pending) startedArchived.set(id, archivedStateOf(id));
  const hidden = signal<ReadonlySet<string>>(pending);

  const publish = () => hidden.set(pending.size + held.size === 0 ? NO_IDS : new Set([...pending, ...held.keys()]));
  const release = (id: string) => {
    clearTimeout(held.get(id)?.timer);
    held.delete(id);
  };
  const isListed = (id: string, wasArchived: boolean) => untracked(wasArchived ? input.archived : input.active).some((session) => session.id === id);
  const holdIfRemoved = (id: string) => {
    const wasArchived = startedArchived.get(id) ?? null;
    startedArchived.delete(id);
    if (wasArchived === null || archivedStateOf(id) === wasArchived || !isListed(id, wasArchived)) return;
    held.set(id, { wasArchived, timer: setTimeout(() => { release(id); publish(); }, NATIVE_LIST_WAIT_MS) });
  };

  cleanup(usePendingSessionRemovalStore.subscribe(({ ids }) => {
    const previous = pending;
    pending = ids;
    for (const id of ids) {
      if (previous.has(id)) continue;
      release(id);
      startedArchived.set(id, archivedStateOf(id));
    }
    for (const id of previous) if (!ids.has(id)) holdIfRemoved(id);
    publish();
  }));
  effect(() => {
    const active = new Set(input.active().map((session) => session.id));
    const archived = new Set(input.archived().map((session) => session.id));
    const dropped = [...held].filter(([id, { wasArchived }]) => !(wasArchived ? archived : active).has(id));
    if (dropped.length === 0) return;
    for (const [id] of dropped) release(id);
    untracked(publish);
  });
  cleanup(() => { for (const id of [...held.keys()]) release(id); });
  return hidden;
}

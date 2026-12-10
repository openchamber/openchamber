type TitledSession = {
  id: string;
  title?: string | null;
  time?: { updated?: number } | null;
};

type SessionSlice = {
  session: readonly TitledSession[];
};

export const EMPTY_SESSION_TITLE_MAP: ReadonlyMap<string, string> = new Map<string, string>();

export function buildSessionTitleMap(states: Iterable<SessionSlice>, sessionIDs: readonly string[]): ReadonlyMap<string, string> {
  if (sessionIDs.length === 0) return EMPTY_SESSION_TITLE_MAP;
  const wanted = new Set(sessionIDs);
  const updatedAtById = new Map<string, number>();
  const titles = new Map<string, string>();
  for (const state of states) {
    for (const session of state.session) {
      if (!wanted.has(session.id)) continue;
      const title = session.title?.trim();
      if (!title) continue;
      const updated = session.time?.updated;
      const updatedAt = typeof updated === "number" && Number.isFinite(updated) ? updated : 0;
      const seenAt = updatedAtById.get(session.id);
      if (seenAt !== undefined && seenAt > updatedAt) continue;
      updatedAtById.set(session.id, updatedAt);
      titles.set(session.id, title);
    }
  }
  return titles.size === 0 ? EMPTY_SESSION_TITLE_MAP : titles;
}

export function areTitleMapsEqual(a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string>): boolean {
  if (a.size !== b.size) return false;
  for (const [key, value] of a) {
    if (b.get(key) !== value) return false;
  }
  return true;
}

export function getSessionIDFromDedupeKey(dedupeKey: string | undefined): string | null {
  if (!dedupeKey?.startsWith("session:")) return null;
  return dedupeKey.slice("session:".length).trim() || null;
}

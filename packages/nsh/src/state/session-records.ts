import type { Session } from "@/lib/opencode/model";
import type { ChildStoreManager } from "@/sync/child-store";
import { computeSubtreeIds } from "@/sync/scoped-blocking-requests";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

let bridged: ChildStoreManager | null = null;

export function setSessionRecordStores(stores: ChildStoreManager): void {
  bridged = stores;
}

export function sessionRecord(id: string): Session | undefined {
  const known = useGlobalSessionsStore.getState().entityById.get(id);
  if (known) return known;
  for (const store of bridged?.children.values() ?? []) {
    const held = store.getState().session.find((session) => session.id === id);
    if (held) return held;
  }
  return undefined;
}

export const sessionStartedAt = (id: string): number | undefined => sessionRecord(id)?.time.created;

export function childSessionsOf(parentId: string): Session[] {
  const found = new Map<string, Session>();
  const stores = [...(bridged?.children.values() ?? [])].map((store) => store.getState().session);
  for (const sessions of [useGlobalSessionsStore.getState().entityById.values(), ...stores]) {
    for (const session of sessions) if (session.parentID === parentId) found.set(session.id, session);
  }
  return [...found.values()];
}

export function descendantSessionsOf(rootId: string): Session[] {
  const byId = new Map(useGlobalSessionsStore.getState().entityById);
  for (const store of bridged?.children.values() ?? []) {
    for (const session of store.getState().session) byId.set(session.id, session);
  }
  const sessions = [...byId.values()];
  const inside = computeSubtreeIds(sessions, rootId);
  return sessions.filter((session) => session.id !== rootId && inside.has(session.id));
}

export function subscribeSessionRecords(listener: () => void): () => void {
  const stopGlobal = useGlobalSessionsStore.subscribe((next, previous) => {
    if (next.entityById !== previous.entityById) listener();
  });
  const stopDirectories = bridged?.subscribeAllSelected((state) => state.session, listener);
  return () => { stopGlobal(); stopDirectories?.(); };
}

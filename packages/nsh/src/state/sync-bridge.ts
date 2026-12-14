import { computed, effect, untracked, type Accessor } from "nsh";
import type { DirectorySessions, SessionRow, Sessions, SessionsByDirectory } from "openchamber-native";
import { useContext } from "react";

import type { Session, SessionStatus } from "@/lib/opencode/model";
import { opencodeClient } from "@/lib/opencode/client";
import { ChildStoreManager, type DirectoryStore } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncContext, SyncRuntimeContext, type SyncRuntime, type SyncSystem } from "@/sync/sync-runtime-context";
import { provide, provideToEveryHook, useHook } from "./hooks/use-hook";
import { getRuntimeKey } from "./runtime-switch";

export type SyncSource = {
  sessions: Accessor<SessionsByDirectory>;
  live: Accessor<Sessions>;
  load: (directory: string) => Promise<void>;
  directory: Accessor<string>;
};

export function useBridgedSyncRuntime(): Accessor<SyncRuntime | null> {
  return useHook(() => useContext(SyncRuntimeContext));
}

const IDLE: SessionStatus = { type: "idle" };
const BUSY: SessionStatus = { type: "busy" };

type Mirrored = { row: SessionRow; session: Session };

const sameRow = (left: SessionRow, right: SessionRow) =>
  left.id === right.id
  && left.title === right.title
  && left.updated === right.updated
  && left.parentId === right.parentId
  && left.projectId === right.projectId
  && left.directory === right.directory
  && left.created === right.created
  && left.idle === right.idle
  && left.viewed === right.viewed
  && left.archived === right.archived
  && left.agent === right.agent
  && left.cost === right.cost;

function toSession(row: SessionRow, directory: string): Session {
  const time: Session["time"] = { created: row.created, updated: row.updated };
  if (row.idle != null) time.idle = row.idle;
  if (row.viewed != null) time.viewed = row.viewed;
  if (row.archived != null) time.archived = row.archived;
  const session: Session = {
    id: row.id,
    projectID: row.projectId,
    directory: row.directory || directory,
    title: row.title,
    cost: row.cost,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time,
  };
  if (row.parentId) session.parentID = row.parentId;
  if (row.agent) session.agent = row.agent;
  return session;
}

type MirroredDirectory = { rows: Map<string, Mirrored>; status: Map<string, SessionStatus> };

const byId = (left: SessionRow, right: SessionRow) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);

function withRow(existing: Session, fromRow: Session): Session {
  const { parentID: _parent, agent: _agent, ...kept } = existing;
  const { idle: _idle, viewed: _viewed, archived: _archived, ...keptTime } = existing.time;
  return { ...kept, ...fromRow, tokens: existing.tokens, time: { ...keptTime, ...fromRow.time } };
}

function mirror(childStores: ChildStoreManager, entry: DirectorySessions, known: MirroredDirectory, liveBusy: ReadonlyMap<string, boolean>): void {
  const rows = [...entry.items].sort(byId);
  const nextRows = new Map<string, Mirrored>();
  const changedRows = new Set<string>();
  const changedStatus = new Map<string, SessionStatus>();
  for (const row of rows) {
    const previous = known.rows.get(row.id);
    const mirrored = previous && sameRow(previous.row, row) ? previous : { row, session: toSession(row, entry.directory) };
    if (mirrored !== previous) changedRows.add(row.id);
    nextRows.set(row.id, mirrored);
    const status = (liveBusy.get(row.id) ?? row.busy) ? BUSY : IDLE;
    if (known.status.get(row.id) !== status) changedStatus.set(row.id, status);
  }
  const removed = [...known.rows.keys()].filter((id) => !nextRows.has(id));
  const store = childStores.ensureChild(entry.directory, { bootstrap: false });
  const state = store.getState();
  const fresh = state.status !== "complete" || state.sessionListSource !== "authoritative";
  known.rows = nextRows;
  for (const id of removed) known.status.delete(id);
  for (const [id, status] of changedStatus) known.status.set(id, status);
  if (!fresh && changedRows.size === 0 && removed.length === 0 && changedStatus.size === 0) return;
  const update: Partial<DirectoryStore> = {};
  if (fresh || changedRows.size > 0 || removed.length > 0) {
    const gone = new Set(removed);
    const current = new Map(state.session.map((session) => [session.id, session]));
    const listed = rows.map((row) => {
      const mirrored = nextRows.get(row.id) ?? { row, session: toSession(row, entry.directory) };
      const existing = current.get(row.id);
      if (!existing) return mirrored.session;
      return changedRows.has(row.id) ? withRow(existing, mirrored.session) : existing;
    });
    const fetchedElsewhere = state.session.filter((session) => !nextRows.has(session.id) && !gone.has(session.id));
    update.session = [...listed, ...fetchedElsewhere].sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
    update.sessionTotal = update.session.length;
  }
  if (fresh || changedStatus.size > 0 || removed.length > 0) {
    const status = { ...state.session_status };
    for (const id of removed) delete status[id];
    for (const [id, next] of known.status) if (fresh || changedStatus.has(id)) status[id] = next;
    update.session_status = status;
  }
  store.setState({ ...update, status: "complete", sessionListSource: "authoritative", sessionStatusReady: true });
}

export function bridgeSync(source: SyncSource): SyncRuntime {
  const childStores = new ChildStoreManager();
  childStores.configure({ onBootstrap: ({ directory }) => source.load(directory) });
  const listeners = new Set<() => void>();
  const runtime: SyncRuntime = {
    childStores,
    messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey: getRuntimeKey() }),
    runtimeKey: getRuntimeKey(),
    sdk: opencodeClient.getSdkClient(),
    currentDirectory: {
      get: () => untracked(source.directory),
      subscribe: (notify) => {
        listeners.add(notify);
        return () => listeners.delete(notify);
      },
    },
  };
  effect(() => {
    source.directory();
    untracked(() => {
      for (const notify of [...listeners]) notify();
    });
  });
  const mirrored = new Map<string, MirroredDirectory>();
  effect(() => {
    const { entries } = source.sessions();
    const liveBusy = new Map(source.live().items.map((item) => [item.id, item.busy]));
    untracked(() => {
      for (const entry of entries) {
        if (!entry.directory) continue;
        let known = mirrored.get(entry.directory);
        if (!known) {
          known = { rows: new Map(), status: new Map() };
          mirrored.set(entry.directory, known);
        }
        mirror(childStores, entry, known, liveBusy);
      }
    });
  });
  const system = computed<SyncSystem>(() => ({ ...runtime, directory: source.directory() }));
  provideToEveryHook(provide(SyncRuntimeContext, () => runtime));
  provideToEveryHook(provide(SyncContext, system));
  return runtime;
}

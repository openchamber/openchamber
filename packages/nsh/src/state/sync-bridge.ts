import { computed, effect, untracked, type Accessor } from "nsh";
import type { DirectorySessions, SessionRow, SessionsByDirectory } from "openchamber-native";

import type { Session, SessionStatus } from "@/lib/opencode/model";
import { opencodeClient } from "@/lib/opencode/client";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncContext, SyncRuntimeContext, type SyncRuntime, type SyncSystem } from "@/sync/sync-runtime-context";
import { provide, provideToEveryHook } from "./hooks/use-hook";
import { getRuntimeKey } from "./runtime-switch";

export type SyncSource = {
  sessions: Accessor<SessionsByDirectory>;
  load: (directory: string) => Promise<void>;
  directory: Accessor<string>;
};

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

type MirroredDirectory = { rows: Map<string, Mirrored>; session: Session[]; status: Record<string, SessionStatus> };

function mirror(childStores: ChildStoreManager, entry: DirectorySessions, known: MirroredDirectory): void {
  let listChanged = known.session.length !== entry.items.length;
  let statusChanged = Object.keys(known.status).length !== entry.items.length;
  const rows = new Map<string, Mirrored>();
  const session: Session[] = [];
  const status: Record<string, SessionStatus> = {};
  entry.items.forEach((row, index) => {
    const previous = known.rows.get(row.id);
    const mirrored = previous && sameRow(previous.row, row) ? previous : { row, session: toSession(row, entry.directory) };
    if (known.session[index] !== mirrored.session) listChanged = true;
    rows.set(row.id, mirrored);
    session.push(mirrored.session);
    status[row.id] = row.busy ? BUSY : IDLE;
    if (known.status[row.id] !== status[row.id]) statusChanged = true;
  });
  known.rows = rows;
  if (listChanged) known.session = session;
  if (statusChanged) known.status = status;
  const store = childStores.ensureChild(entry.directory, { bootstrap: false });
  const state = store.getState();
  if (state.session === known.session && state.session_status === known.status && state.status === "complete") return;
  store.setState({
    status: "complete",
    session: known.session,
    sessionTotal: known.session.length,
    sessionListSource: "authoritative",
    session_status: known.status,
    sessionStatusReady: true,
  });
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
    untracked(() => {
      for (const entry of entries) {
        let known = mirrored.get(entry.directory);
        if (!known) {
          known = { rows: new Map(), session: [], status: {} };
          mirrored.set(entry.directory, known);
        }
        mirror(childStores, entry, known);
      }
    });
  });
  const system = computed<SyncSystem>(() => ({ ...runtime, directory: source.directory() }));
  provideToEveryHook(provide(SyncRuntimeContext, () => runtime));
  provideToEveryHook(provide(SyncContext, system));
  return runtime;
}

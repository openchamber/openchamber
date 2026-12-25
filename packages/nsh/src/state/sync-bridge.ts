import { computed, effect, signal, untracked, type Accessor } from "nsh";
import type { DirectorySessions, SessionRow, Sessions, SessionsByDirectory } from "openchamber-native";
import { useContext } from "react";

import type { Session, SessionStatus } from "@/lib/opencode/model";
import { opencodeClient } from "@/lib/opencode/client";
import { normalizePath } from "@/lib/pathNormalization";
import { isDirectoryUnknown, useDirectoryStore } from "@/stores/useDirectoryStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { ChildStoreManager, type DirectoryStore } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { setSyncRefs } from "@/sync/sync-refs";
import { SyncContext, SyncRuntimeContext, type SyncRuntime, type SyncSystem } from "@/sync/sync-runtime-context";
import { sendingSessions } from "../chat/pending-prompts";
import { stagedReverts } from "../chat/staged-reverts";
import { select } from "./bind";
import { provide, provideToEveryHook, useHook } from "./hooks/use-hook";
import { streamReconnects } from "./connection-bridge";
import { getRuntimeKey } from "./runtime-switch";
import { linkedParentId, parsedMetadata } from "./session-metadata-bridge";
import { sessionOutcomeOf } from "./session-outcome";
import { setSessionRecordStores } from "./session-records";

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

// The shown session's own transcript reports its turn as streaming (`Transcript` change "busy"),
// while the native session list can keep the row idle for a turn another client started. React's
// phase (`useSessionActivity`) returns idle as soon as the status store is authoritative, so a
// streaming turn with an idle status lost its Stop control, its status row and its elapsed time.
// Publishing the streamed session here makes it win in mirror(), and every consumer of the status
// store follows: the composer's Stop, the status row and the sidebar's active-turn mark.
const streamingNow = signal<ReadonlySet<string>>(new Set());
export const setStreamingSession = (sessionId: string | null, working: boolean): void => {
  if (!sessionId) return;
  const current = untracked(streamingNow);
  if (current.has(sessionId) === working) return;
  const next = new Set(current);
  if (working) next.add(sessionId);
  else next.delete(sessionId);
  streamingNow.set(next);
};

const NO_TOKENS: Session["tokens"] = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } };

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
  && left.outcome === right.outcome
  && left.agent === right.agent
  && left.model === right.model
  && left.variant === right.variant
  && left.cost === right.cost
  && left.metadata === right.metadata;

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
    tokens: useGlobalSessionsStore.getState().entityById.get(row.id)?.tokens ?? NO_TOKENS,
    time,
  };
  const metadata = row.metadata ? parsedMetadata(row.metadata) : undefined;
  if (metadata) session.metadata = metadata;
  const parentID = row.parentId || linkedParentId(metadata);
  if (parentID) session.parentID = parentID;
  if (row.agent) session.agent = row.agent;
  const slash = row.model?.indexOf("/") ?? -1;
  if (row.model && slash > 0) {
    session.model = { providerID: row.model.slice(0, slash), id: row.model.slice(slash + 1), ...(row.variant && { variant: row.variant }) };
  }
  const outcome = sessionOutcomeOf(row.outcome);
  if (outcome) session.outcome = outcome;
  const revertedTo = untracked(stagedReverts).get(row.id);
  if (revertedTo) session.revert = { messageID: revertedTo };
  return session;
}

// React's directory bootstrap reads the server's active sessions (`session.active`) and treats every
// other session as idle until a status event says otherwise. A native row's `busy` comes from the
// session's busy/idle times, which stay "busy" for a turn the server no longer runs (a stopped or
// orphaned turn), and the live list carries the same flag. So a session the server did not list as
// active is idle until its row or its live flag changes after the snapshot.
type ActiveSnapshot = { active: ReadonlySet<string>; rows: ReadonlyMap<string, SessionRow>; live: ReadonlyMap<string, boolean> };
type MirroredDirectory = { rows: Map<string, Mirrored>; status: Map<string, SessionStatus>; snapshot?: ActiveSnapshot; reading?: boolean; read: number; stale: Set<string> };

const staleBusy = signal<ReadonlySet<string>>(new Set());
/** Sessions whose native busy flag the server's active sessions contradict (see ActiveSnapshot): the
 * sidebar and the session switcher, which read the native rows, leave them idle as React does. */
export const staleBusySessions: Accessor<ReadonlySet<string>> = staleBusy;

const byId = (left: SessionRow, right: SessionRow) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);

function withRow(existing: Session, { revert: _revert, ...fromRow }: Session): Session {
  const { parentID: _parent, agent: _agent, model: _model, outcome: _outcome, metadata: _metadata, ...kept } = existing;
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
    const snapshot = known.snapshot;
    const snapshotRow = snapshot?.rows.get(row.id);
    const held = snapshot && snapshotRow && sameRow(snapshotRow, row) && snapshotRow.busy === row.busy && snapshot.live.get(row.id) === liveBusy.get(row.id);
    const nativeBusy = liveBusy.get(row.id) ?? row.busy;
    const streaming = streamingNow().has(row.id) || sendingSessions().has(row.id);
    const status = (streaming || (held ? snapshot.active.has(row.id) : nativeBusy)) ? BUSY : IDLE;
    if (held && nativeBusy && !snapshot.active.has(row.id) && !streaming) known.stale.add(row.id);
    else known.stale.delete(row.id);
    if (known.status.get(row.id) !== status) changedStatus.set(row.id, status);
  }
  const removed = [...known.rows.keys()].filter((id) => !nextRows.has(id));
  for (const id of removed) known.stale.delete(id);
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

function followStagedReverts(childStores: ChildStoreManager): void {
  let known: ReadonlyMap<string, string> = new Map();
  effect(() => {
    const next = stagedReverts();
    const changed = new Set([...known, ...next].flatMap(([id]) => (known.get(id) === next.get(id) ? [] : [id])));
    known = next;
    if (changed.size === 0) return;
    untracked(() => {
      for (const store of childStores.children.values()) {
        const { session } = store.getState();
        if (!session.some((item) => changed.has(item.id))) continue;
        store.setState({ session: session.map((item) => {
          if (!changed.has(item.id)) return item;
          const messageID = next.get(item.id);
          return { ...item, revert: messageID ? { messageID } : undefined };
        }) });
      }
    });
  });
}

const sameTokens = (left: Session["tokens"], right: Session["tokens"]) => left === right || JSON.stringify(left) === JSON.stringify(right);

function followTokens(childStores: ChildStoreManager): void {
  useGlobalSessionsStore.subscribe(({ entityById }, previous) => {
    if (entityById === previous.entityById) return;
    for (const store of childStores.children.values()) {
      let changed = false;
      const session = store.getState().session.map((item) => {
        const tokens = entityById.get(item.id)?.tokens;
        if (!tokens || sameTokens(item.tokens, tokens)) return item;
        changed = true;
        return { ...item, tokens };
      });
      if (changed) store.setState({ session });
    }
  });
}

export function bridgeSync(source: SyncSource): SyncRuntime {
  const childStores = new ChildStoreManager({ seedsSessions: () => false });
  childStores.configure({ onBootstrap: ({ directory }) => source.load(directory) });
  followStagedReverts(childStores);
  followTokens(childStores);
  setSessionRecordStores(childStores);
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
  const shownDirectory = select(useDirectoryStore, (state) => isDirectoryUnknown(state) ? "" : state.currentDirectory);
  effect(() => {
    const directory = normalizePath(shownDirectory() || source.directory()) ?? "";
    untracked(() => setSyncRefs(runtime.sdk, childStores, directory));
  });
  effect(() => {
    source.directory();
    untracked(() => {
      for (const notify of [...listeners]) notify();
    });
  });
  const mirrored = new Map<string, MirroredDirectory>();
  const publishStale = () => {
    const next = new Set<string>();
    for (const known of mirrored.values()) for (const id of known.stale) next.add(id);
    const current = untracked(staleBusy);
    if (next.size !== current.size || [...next].some((id) => !current.has(id))) staleBusy.set(next);
  };
  const latest = new Map<string, DirectorySessions>();
  let liveNow: ReadonlyMap<string, boolean> = new Map();
  const readActive = (directory: string, known: MirroredDirectory, again = false) => {
    if (!again && (known.reading || known.snapshot)) return;
    known.reading = true;
    const read = ++known.read;
    const rows = new Map(latest.get(directory)?.items.map((row) => [row.id, row]));
    const live = new Map(liveNow);
    void opencodeClient.getActiveSessionStatuses(directory).then((statuses) => {
      if (read !== known.read) return;
      known.reading = false;
      const entry = latest.get(directory);
      if (!statuses || !entry) return;
      known.snapshot = { active: new Set(Object.keys(statuses)), rows, live };
      mirror(childStores, entry, known, liveNow);
      publishStale();
    }, () => { if (read === known.read) known.reading = false; });
  };
  effect(() => {
    if (!streamReconnects()) return;
    untracked(() => { for (const [directory, known] of mirrored) readActive(directory, known, true); });
  });
  effect(() => {
    const { entries } = source.sessions();
    void streamingNow();
    void sendingSessions();
    const liveBusy = new Map(source.live().items.map((item) => [item.id, item.busy]));
    liveNow = liveBusy;
    untracked(() => {
      for (const entry of entries) {
        if (!entry.directory) continue;
        let known = mirrored.get(entry.directory);
        if (!known) {
          known = { rows: new Map(), status: new Map(), stale: new Set(), read: 0 };
          mirrored.set(entry.directory, known);
        }
        latest.set(entry.directory, entry);
        mirror(childStores, entry, known, liveBusy);
        readActive(entry.directory, known);
      }
      publishStale();
    });
  });
  const system = computed<SyncSystem>(() => ({ ...runtime, directory: source.directory() }));
  provideToEveryHook(provide(SyncRuntimeContext, () => runtime));
  provideToEveryHook(provide(SyncContext, system));
  return runtime;
}

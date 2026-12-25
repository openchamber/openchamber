import { cleanup, effect, untracked } from "nsh";

import { buildKnownSessionDirectories } from "@/components/session/sidebar/list/sessionListDirectories";
import { startGlobalSessionsPolling } from "@/hooks/useGlobalSessionsPolling";
import { ensureChatsRootDirectory } from "@/lib/chatDirectories";
import { subscribeOpenchamberEvents } from "@/lib/openchamberEvents";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { ensureGlobalSessionsLoaded, refreshGlobalSessions, refreshGlobalSessionsForDirectories, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { useSessionDraftsStore } from "@/stores/useSessionDraftsStore";

import { memo, select } from "../state/bind";
import { createConnectionReads, createDirectoryLoads } from "./directory-loads";

const sameDirectories = (left: ReadonlySet<string>, right: ReadonlySet<string>) =>
  left.size === right.size && [...left].every((directory) => right.has(directory));

const READ_AGAIN_MS = 2_000;

const pageVisibility = {
  isHidden: () => document.visibilityState === "hidden",
  onVisible: (listener: () => void) => {
    const shown = () => {
      if (document.visibilityState !== "hidden") listener();
    };
    document.addEventListener("visibilitychange", shown);
    return () => document.removeEventListener("visibilitychange", shown);
  },
};

const chatRootsReady = (): Promise<boolean> =>
  ensureChatsRootDirectory().catch(() => ensureChatsRootDirectory()).then(() => true, () => false);

export function syncSessionList(isOpen: () => boolean): void {
  const connected = memo(isOpen);
  const connection = memo(() => (connected() ? getRuntimeKey() : null));
  const projects = select(useProjectsStore, (state) => state.projects);
  const worktrees = select(useSessionUIStore, (state) => state.availableWorktreesByProject);
  const known = memo(() => buildKnownSessionDirectories(projects(), worktrees(), { includeWorktrees: true }), sameDirectories);

  const reads = createConnectionReads();
  effect(() => {
    const runtime = connection();
    if (runtime === null) return;
    // React loads the session drafts store on sync start and on drafts events (session-drafts-sync);
    // without it the sidebar's draft rows never paint.
    void useSessionDraftsStore.getState().load();
    const first = untracked(() => reads.next(runtime));
    const startedEarlier = first === "cached" && useGlobalSessionsStore.getState().status !== "idle";
    let readAgain: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const load = async (initial: boolean) => {
      if (!(await chatRootsReady())) return false;
      if (initial && first === "cached") await ensureGlobalSessionsLoaded();
      else await refreshGlobalSessions();
      const ready = getRuntimeKey() === runtime && useGlobalSessionsStore.getState().status === "ready";
      if (initial && startedEarlier && ready && !stopped) {
        readAgain = setTimeout(() => void refreshGlobalSessions(), READ_AGAIN_MS);
      }
      return ready;
    };
    const stopPolling = startGlobalSessionsPolling(
      () => load(true),
      () => load(false),
      undefined,
      undefined,
      pageVisibility,
      undefined,
      () => useGlobalSessionsStore.getState().refreshSessionHead(),
    );
    return () => {
      stopped = true;
      clearTimeout(readAgain);
      stopPolling();
    };
  });

  const loads = createDirectoryLoads(async (directories) => (await chatRootsReady())
    && (await refreshGlobalSessionsForDirectories(directories).then(() => true, () => false)));
  effect(() => {
    const runtime = connection();
    const directories = known();
    untracked(() => loads.update(runtime, directories));
  });

  let timeout: ReturnType<typeof setTimeout> | null = null;
  let refreshAll = false;
  const requested = new Set<string>();
  const clearPending = () => {
    if (timeout) clearTimeout(timeout);
    timeout = null;
    refreshAll = false;
    requested.clear();
  };
  effect(() => {
    if (!connected()) untracked(clearPending);
  });
  const unsubscribe = subscribeOpenchamberEvents((event) => {
    if (event.type === "session-drafts-changed" || event.type === "event-stream-ready") void useSessionDraftsStore.getState().load();
    if (event.type === "scheduled-task-ran") refreshAll = true;
    else if (event.type === "session-created") requested.add(event.directory);
    else return;
    if (timeout) clearTimeout(timeout);
    timeout = setTimeout(() => {
      timeout = null;
      if (!untracked(connected)) return clearPending();
      if (refreshAll) {
        refreshAll = false;
        requested.clear();
        void refreshGlobalSessions();
        return;
      }
      const directories = [...requested];
      requested.clear();
      if (directories.length) loads.refresh(directories);
    }, 500);
  });
  cleanup(() => {
    clearPending();
    unsubscribe();
  });
}

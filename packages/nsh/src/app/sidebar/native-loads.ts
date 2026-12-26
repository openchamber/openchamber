import { computed, effect, signal, untracked, type Accessor, type Signal } from "nsh";

import { nodeIdOfLocation } from "@/lib/locations/location";
import { opencodeClient } from "@/lib/opencode/client";
import { normalizePath } from "@/lib/pathNormalization";
import { partitionWorktreesByRegisteredProject } from "@/lib/worktrees/worktreeManager";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useGlobalBlockingRequestsStore } from "@/sync/global-blocking-requests";

import { bindNativeSidebarLists, nativeSidebarLists } from "../../ported/components/session/sidebar/nativeSidebarLists";
import { filesystemHome } from "../../sources/filesystem-home";
import { memo, select } from "../../state/bind";
import { parentOfSession } from "../../state/session-events-bridge";
import { shallow } from "../../state/zustand-shallow";
import { trace, tracing } from "../../testbuild/trace";
import type { SidebarCollectionInput } from "./collection";
import { coalesceSidebarEntries, listedInSidebar, sidebarSessionEntries, unknownSessionDirectories, type SidebarNative } from "./native-source";
import { expandedSessionIds } from "./project-view";

const ignore = (): undefined => undefined;
const RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 10_000, 45_000];

type NativeRequests = {
  directories: Set<string>;
  projectDirectories: Set<string>;
  pendingGit: Signal<number>;
  rootBatchSettled: Signal<boolean>;
  firstPreview: Signal<"waiting" | "pending" | "done">;
  firstVisibleSession: Signal<boolean>;
  previewFrameReleased: Signal<boolean>;
  parents: Set<string>;
  waiting: Set<string>;
  failed: Signal<ReadonlySet<string>>;
  tries: Signal<number>;
};

const MAX_LINEAGE = 16;

async function unlistedLineage(sessionId: string, listed: ReadonlySet<string>): Promise<string[]> {
  const parents: string[] = [];
  let id = sessionId;
  while (!listed.has(id) && parents.length < MAX_LINEAGE) {
    const parent = parentOfSession(id) ?? (await opencodeClient.getSessionUnscoped(id)).parentID;
    if (!parent) break;
    parents.push(parent);
    id = parent;
  }
  return parents;
}

export function followNativeLists(source: Accessor<SidebarNative | null>): void {
  effect(() => {
    const native = source();
    if (!native) return;
    const entries = coalesceSidebarEntries(() => native, () => native.sessions().entries);
    const sessions = computed(() => ({ entries: sidebarSessionEntries(entries()) }));
    if (tracing("sidebar")) effect(() => trace("sidebar", "workspace-sessions", native.sessions().entries.map((entry) => ({ directory: entry.directory, items: entry.items.length }))));
    const active = select(useGlobalSessionsStore, (state) => state.activeSessions);
    return bindNativeSidebarLists({
      seed: (loaded) => {
        if (!native.connection()) return [];
        const archivedIds = new Set(native.archived().entries.flatMap((entry) => entry.items.map((row) => row.id)));
        return active().filter((session) => {
          const directory = normalizePath(session.directory);
          return directory !== null && !loaded.has(directory) && !archivedIds.has(session.id) && listedInSidebar(session);
        });
      },
      sessions,
      git: native.git,
      home: filesystemHome,
      partitionWorktrees: partitionWorktreesByRegisteredProject,
    });
  });
}

export function followNativeLoads(input: SidebarCollectionInput, baseKnown: Accessor<ReadonlySet<string>>) {
  followNativeLists(input.native);
  const storedArchive = select(useGlobalSessionsStore, (state) => state.archivedSessions);
  const requested = new WeakMap<SidebarNative, { connection: string; requests: NativeRequests }>();
  const requestsOf = (native: SidebarNative, connection: string): NativeRequests => {
    const known = requested.get(native);
    if (known?.connection === connection) return known.requests;
    const requests: NativeRequests = {
      directories: new Set(), projectDirectories: new Set(), pendingGit: signal(0),
      rootBatchSettled: signal(false), firstPreview: signal("waiting"), parents: new Set(), waiting: new Set(),
      firstVisibleSession: signal(false), previewFrameReleased: signal(false),
      failed: signal<ReadonlySet<string>>(new Set()), tries: signal(0),
    };
    requested.set(native, { connection, requests });
    return requests;
  };
  const connected = (): { native: SidebarNative; requests: NativeRequests } | null => {
    const native = input.native();
    const connection = native?.connection();
    if (native && !connection) requested.delete(native);
    return native && connection ? { native, requests: requestsOf(native, connection) } : null;
  };
  effect(() => {
    const current = connected();
    if (!current) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const load = (attempt: number) => void current.native.loadOpencodeProjects().catch(() => {
      if (!stopped) timer = setTimeout(() => load(attempt + 1), RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)]);
    });
    load(0);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  });
  effect(() => {
    const current = connected();
    if (!current) return;
    const { native, requests: { directories, firstPreview } } = current;
    if (firstPreview() !== "waiting" || directories.size > 0) return;
    const project = input.projects().find(({ id }) => id === input.activeProjectId())?.normalizedPath;
    const directory = normalizePath(project ?? native.selectedDirectory());
    if (!directory || !baseKnown().has(directory)) return;
    firstPreview.set("pending");
    void native.loadPreview(directory).catch(ignore).finally(() => firstPreview.set("done"));
  });
  effect(() => {
    const current = connected();
    if (!current) return;
    const { native, requests: { projectDirectories, pendingGit, firstPreview, previewFrameReleased } } = current;
    // Keep topology publication off the preview's first visible frame.
    if (firstPreview() !== "waiting" && !previewFrameReleased()) return;
    const pending = [...new Set(input.projects().map(({ normalizedPath }) => normalizedPath))]
      .filter((directory) => !projectDirectories.has(directory));
    if (pending.length === 0) return;
    pending.forEach((directory) => projectDirectories.add(directory));
    pendingGit.update((count) => count + pending.length);
    for (const directory of pending) {
      void native.loadGit(directory).catch(ignore).finally(() => pendingGit.update((count) => count - 1));
    }
  });
  effect(() => {
    const current = connected();
    if (!current) return;
    const { native, requests } = current;
    if (requests.firstPreview() !== "done" || requests.previewFrameReleased()) return;
    if (!input.isVisible() || !untracked(native.sessions).entries.some((entry) => entry.items.length > 0)) {
      requests.previewFrameReleased.set(true);
      return;
    }
    // A collapsed group, an empty viewport, or a backgrounded window must
    // not stall the complete root load while waiting for a visible row.
    if (!requests.firstVisibleSession()) {
      const timeout = setTimeout(() => requests.previewFrameReleased.set(true), 1_000);
      return () => clearTimeout(timeout);
    }
    let next: number | undefined;
    const first = requestAnimationFrame(() => {
      next = requestAnimationFrame(() => requests.previewFrameReleased.set(true));
    });
    const timeout = setTimeout(() => requests.previewFrameReleased.set(true), 1_000);
    return () => {
      cancelAnimationFrame(first);
      if (next !== undefined) cancelAnimationFrame(next);
      clearTimeout(timeout);
    };
  });
  effect(() => {
    const current = connected();
    if (!current) return;
    const { native, requests: { directories, pendingGit, projectDirectories, rootBatchSettled, firstPreview, previewFrameReleased, failed: failedReads, tries } } = current;
    tries();
    // Workspace Git publishes its topology before each promise settles. Wait
    // for all registered roots so discovered worktrees enter the same batch.
    if (pendingGit() > 0 || firstPreview() === "pending" || (firstPreview() === "done" && !previewFrameReleased()) ||
        input.projects().some(({ normalizedPath }) => !projectDirectories.has(normalizedPath))) return;
    const scopes = [...baseKnown()].filter((directory) => !directories.has(directory));
    if (scopes.length === 0) return;
    const activeProject = input.projects().find((project) => project.id === input.activeProjectId())?.normalizedPath;
    const first = scopes.findIndex((directory) => directory === activeProject);
    if (first > 0) scopes.unshift(...scopes.splice(first, 1));
    scopes.forEach((directory) => directories.add(directory));
    trace("sidebar", "load-sessions", scopes);
    const settle = (failed: readonly string[]) => {
      failed.forEach((directory) => directories.delete(directory));
      failedReads.set(new Set([...untracked(failedReads)].filter((directory) => !scopes.includes(directory)).concat(failed)));
    };
    void native.loadSessions(scopes).then((failed) => {
      settle(failed);
      trace("sidebar", "load-sessions-done", { scopes, failed });
    }).catch((error: unknown) => {
      settle(scopes);
      trace("sidebar", "load-sessions-failed", { scopes, error: String(error) });
    }).finally(() => rootBatchSettled.set(true));
  });
  effect(() => {
    const requests = connected()?.requests;
    if (!requests || requests.failed().size === 0) return;
    const attempt = untracked(requests.tries);
    const timeout = setTimeout(() => requests.tries.update((count) => count + 1), RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)]);
    return () => clearTimeout(timeout);
  });
  effect(() => {
    const current = connected();
    if (!current) return;
    const { native, requests: { parents, rootBatchSettled } } = current;
    if (input.projects().length > 0 && !rootBatchSettled()) return;
    const ids = expandedSessionIds(input.view.expandedParents()).filter((id) => !parents.has(id));
    if (ids.length === 0) return;
    ids.forEach((id) => parents.add(id));
    void native.loadChildren(ids).catch(() => ids.forEach((id) => parents.delete(id)));
  });
  const blocking = select(useGlobalBlockingRequestsStore, (state) => state.bySession);
  effect(() => {
    const current = connected();
    if (!current) return;
    const { native, requests: { waiting, rootBatchSettled } } = current;
    if (input.projects().length > 0 && !rootBatchSettled()) return;
    const asking = blocking();
    if (asking.size === 0) {
      waiting.clear();
      return;
    }
    const listed = new Set(native.sessions().entries.flatMap((entry) => entry.items.map(({ id }) => id)));
    for (const id of waiting) if (listed.has(id) || !asking.has(id)) waiting.delete(id);
    for (const id of asking.keys()) {
      if (listed.has(id) || waiting.has(id)) continue;
      waiting.add(id);
      void unlistedLineage(id, listed)
        .then((parents) => (parents.length > 0 ? native.loadChildren(parents) : undefined))
        .catch(() => waiting.delete(id));
    }
  });
  const unknown = memo(() => unknownSessionDirectories([...nativeSidebarLists().sessions, ...storedArchive()], baseKnown())
    .filter((directory) => nodeIdOfLocation(directory) === null), shallow);
  effect(() => {
    const native = connected()?.native;
    const directories = unknown();
    if (!native || directories.length === 0) return;
    const check = () => void native.checkFolders(directories).catch(ignore);
    check();
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  });
  const noFailures: ReadonlySet<string> = new Set();
  return {
    onVisibleSessionRow: () => {
      const current = untracked(connected);
      if (current && !untracked(current.requests.firstVisibleSession)) current.requests.firstVisibleSession.set(true);
    },
    failed: (): ReadonlySet<string> => connected()?.requests.failed() ?? noFailures,
    retry: () => untracked(connected)?.requests.tries.update((count) => count + 1),
  };
}

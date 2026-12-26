import { cleanup, computed, effect, signal, untracked, type Accessor } from "nsh";
import { Data, Workspace } from "openchamber-native";
import type { ArchivedSessions, DirectorySessions, GitByDirectory, OpencodeProjects, SessionRow } from "openchamber-native";

import { checkFolders } from "@/lib/locations/folderPresence";
import type { Session } from "@/lib/opencode/model";
import { normalizePath } from "@/lib/pathNormalization";
import { isBtwSession } from "@/lib/sessionBtwMetadata";

import { loadSelectedSidebarPreview } from "./startup-preview";
import { status } from "../../sources/desktop-data";
import { readableServer } from "../../state/connection-bridge";
import { isNativeChatDirectory, sessionOfNativeRow } from "../../ported/components/session/sidebar/nativeSidebarLists";
import { isSessionlessWorkflowAgent, resolveSessionNestingParentId } from "./session-lineage";

export type SidebarSessionRow = SessionRow & { hasChildren?: boolean };
export type SidebarDirectorySessions = Omit<DirectorySessions, "items"> & { items: SidebarSessionRow[] };
export type SidebarSessions = { entries: SidebarDirectorySessions[] };

export type SidebarNative = {
  connection: Accessor<string | null>;
  sessions: Accessor<SidebarSessions>;
  git: Accessor<GitByDirectory>;
  archived: Accessor<ArchivedSessions>;
  opencodeProjects: Accessor<OpencodeProjects>;
  selectedDirectory: Accessor<string | null>;
  loadPreview: (directory: string) => Promise<void>;
  loadSessions: (directories: string[]) => Promise<string[]>;
  loadGit: (directory: string) => Promise<void>;
  loadChildren: (parentIds: string[]) => Promise<void>;
  checkFolders: (directories: string[]) => Promise<void>;
  loadOpencodeProjects: () => Promise<void>;
  readAhead?: (sessionId: string) => Promise<void>;
};

export function coalesceSidebarEntries<T>(owner: Accessor<object | null>, read: Accessor<readonly T[]>): Accessor<readonly T[]> {
  const snapshot = () => ({ owner: owner(), entries: read() });
  const output = signal(untracked(snapshot));
  let pending: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => {
    if (pending !== undefined) clearTimeout(pending);
    pending = undefined;
  };
  const flush = () => {
    cancel();
    output.set(untracked(snapshot));
  };
  if (typeof document !== "undefined") {
    const onHidden = () => {
      if (document.hidden && pending !== undefined) flush();
    };
    document.addEventListener("visibilitychange", onHidden);
    cleanup(() => document.removeEventListener("visibilitychange", onHidden));
  }
  cleanup(cancel);
  effect(() => {
    const next = snapshot();
    const previous = untracked(output);
    if (next.owner === previous.owner && next.entries === previous.entries) {
      cancel();
      return;
    }
    if (next.owner !== previous.owner || !previous.entries.length || !next.entries.length ||
        typeof document === "undefined" || document.hidden) {
      flush();
    } else if (pending === undefined) {
      // Do not extend the deadline on subsequent updates.
      pending = setTimeout(flush, 100);
    }
  });
  return () => {
    const current = output();
    return current.owner === owner() ? current.entries : read();
  };
}

export async function workspaceNative(): Promise<SidebarNative> {
  const [sessions, git, archived, opencodeProjects] = await Promise.all([
    Workspace.sessions(), Workspace.git(), Workspace.archivedSessions(), Workspace.opencodeProjects(),
  ]);
  return {
    connection: readableServer, sessions, git, archived, opencodeProjects,
    selectedDirectory: () => status().project || null,
    loadPreview: (directory) => loadSelectedSidebarPreview(status().server, directory),
    loadSessions: (directories) => Workspace.loadSidebarSessions(directories),
    loadGit: (directory) => Workspace.loadGit(directory),
    loadChildren: (parentIds) => Workspace.loadChildren(parentIds),
    checkFolders,
    loadOpencodeProjects: () => Workspace.loadOpencodeProjects(),
    readAhead: (sessionId) => Data.readAhead(sessionId),
  };
}

const sessionOfRow = (row: SessionRow, directory: string): Session => sessionOfNativeRow(row, directory);

export const listedInSidebar = (session: Session): boolean => !isBtwSession(session) && !isSessionlessWorkflowAgent(session);

export function sidebarSessionEntries(entries: readonly SidebarDirectorySessions[]): SidebarDirectorySessions[] {
  const sessionById = new Map<string, Session>();
  for (const entry of entries) {
    for (const row of entry.items) if (!sessionById.has(row.id)) sessionById.set(row.id, sessionOfRow(row, entry.directory));
  }
  return entries.map((entry) => ({
    ...entry,
    items: entry.items.flatMap((row) => {
      const session = sessionById.get(row.id);
      if (!session || !listedInSidebar(session)) return [];
      const parentId = resolveSessionNestingParentId(session, (id) => sessionById.get(id));
      return parentId === (row.parentId ?? null) ? [row] : [{ ...row, parentId }];
    }),
  }));
}

export function sidebarArchivedSessions(entries: readonly DirectorySessions[]): Session[] {
  const byId = new Map<string, Session>();
  for (const entry of entries) {
    for (const row of entry.items) {
      if (byId.has(row.id)) continue;
      const session = sessionOfRow(row, entry.directory);
      if (session.time.archived === undefined) session.time.archived = session.time.updated;
      if (listedInSidebar(session)) byId.set(row.id, session);
    }
  }
  return [...byId.values()];
}

export const isUnder = (directory: string, roots: ReadonlySet<string>): boolean => (
  roots.has(directory) || [...roots].some((root) => directory.startsWith(root.endsWith("/") ? root : `${root}/`))
);

export function unknownSessionDirectories(sessions: readonly Session[], known: ReadonlySet<string>): string[] {
  const unknown = new Set<string>();
  for (const session of sessions) {
    const directory = normalizePath(session.directory);
    if (session.parentID || !directory || isNativeChatDirectory(directory) || isUnder(directory, known)) continue;
    unknown.add(directory);
  }
  return [...unknown].sort();
}

export function parentsWithChildren(entries: readonly SidebarDirectorySessions[]): ReadonlySet<string> {
  return new Set(entries.flatMap((entry) => entry.items.flatMap((row) => (row.hasChildren === true ? [row.id] : []))));
}

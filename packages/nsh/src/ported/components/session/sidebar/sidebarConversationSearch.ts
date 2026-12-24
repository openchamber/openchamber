// packages/ui's sidebarConversationSearch.ts without useExcludeChildSearchResults. That module
// imports sync/session-children-window, whose top level installs the session parent resolver and
// lineage loaders; NSH's sidebar reads parents from the native session rows instead
// (nativeSidebarLists), so it takes the two pure functions here, unchanged.
import type { Session } from "@/lib/opencode/model";
import { nodeIdOfLocation } from "@/lib/locations/location";
import type { ConversationMetadata } from "@/lib/search/conversationSearch";
import { normalizePath } from "@/lib/pathNormalization";
import type { WorktreeMetadata } from "@/types/worktree";
import type { DirectoryOwner, SidebarNodeWork } from "@/components/session/sidebar/sessions/sessionOwnership";
import type { ReadOnlySessionAssociation } from "@/lib/worktrees/readOnlySessionAssociation";

type SearchProject = { id: string; label?: string; normalizedPath: string };
type ScopeInput = {
  projects: readonly SearchProject[];
  worktrees: ReadonlyMap<string, WorktreeMetadata[]>;
  knownDirectories: ReadonlySet<string>;
  isVSCode: boolean;
  nestedSessionOwners?: ReadonlyMap<string, ReadOnlySessionAssociation>;
  machineCheckouts?: readonly SidebarNodeWork[];
  showOtherMachines?: boolean;
};

export function resolveSidebarSearchScope({ projects, worktrees, knownDirectories, isVSCode, nestedSessionOwners, machineCheckouts = [], showOtherMachines = true }: ScopeInput) {
  const knownDirectoryKeys = new Set([...knownDirectories].map((directory) => normalizePath(directory)));
  const roots = new Set<string>();
  for (const project of projects) {
    roots.add(project.normalizedPath);
    for (const worktree of worktrees.get(project.normalizedPath) ?? []) roots.add(normalizePath(worktree.path) ?? worktree.path);
  }
  for (const checkout of machineCheckouts) {
    for (const directory of [checkout.directory, ...(checkout.worktrees ?? []), ...(checkout.chosenWorktrees ?? [])]) {
      const root = normalizePath(directory);
      if (root) roots.add(root);
    }
  }
  const isAdmitted = (directory: string | null): boolean => {
    const normalized = normalizePath(directory);
    if (!normalized) return false;
    if (knownDirectoryKeys.has(normalized)) return true;
    if (isVSCode) return false;
    let candidate: string | null = normalized;
    while (candidate) {
      if (roots.has(candidate) || knownDirectoryKeys.has(candidate)) return true;
      const slash = candidate.lastIndexOf("/");
      candidate = slash > 0 ? candidate.slice(0, slash) : null;
    }
    return false;
  };
  const isSessionAdmitted = (directory: string | null, sessionId?: string): boolean => {
    if (!showOtherMachines && nodeIdOfLocation(directory)) return false;
    return isAdmitted(directory) || Boolean(!isVSCode && sessionId && nestedSessionOwners?.has(sessionId)
      && nestedSessionOwners.get(sessionId)?.directory === normalizePath(directory));
  };
  const directories = isVSCode ? [...knownDirectories].sort() : undefined;
  return { directories, available: directories === undefined || directories.length > 0, isAdmitted, isSessionAdmitted };
}

export function sidebarSearchMetadata(input: {
  sessions: readonly Session[];
  isAdmitted: (directory: string | null, sessionId?: string) => boolean;
  owners: ReadonlyMap<string, DirectoryOwner>;
  projects: readonly SearchProject[];
  worktrees: ReadonlyMap<string, WorktreeMetadata[]>;
  goneArchivedIds?: ReadonlySet<string>;
}): ConversationMetadata[] {
  const seen = new Set<string>();
  const projects = new Map(input.projects.map((project) => [project.id, project]));
  return input.sessions.flatMap((session) => {
    const directory = normalizePath(session.directory);
    const archived = Boolean(session.time?.archived) || Boolean(input.goneArchivedIds?.has(session.id));
    if (session.parentID || seen.has(session.id) || !input.isAdmitted(directory, !archived ? session.id : undefined)) return [];
    seen.add(session.id);
    const owner = input.owners.get(session.id);
    const project = owner ? projects.get(owner.projectId) : undefined;
    const worktree = owner ? input.worktrees.get(project?.normalizedPath ?? owner.projectRoot)?.find((worktree) => normalizePath(worktree.path) === owner.scopeDirectory) : undefined;
    return [{ sessionId: session.id, title: session.title ?? "", directory, archived, updatedAt: session.time?.updated, projectLabel: project?.label ?? project?.normalizedPath.split("/").pop() ?? null, worktreeLabel: worktree?.branch ?? worktree?.name ?? null }];
  });
}

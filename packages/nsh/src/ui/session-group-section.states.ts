import type { SessionGroupSectionProps } from "@/components/session/sidebar/projects/SessionGroupSection";
import type { SessionGroup, SessionNode } from "@/components/session/sidebar/types";
import type { SessionFolder } from "@/stores/useSessionFoldersStore";

export const sessionGroupProject = { id: "fixture-project", path: "/workspace", label: "Workspace" };
export const sessionGroupWorktree = "/elsewhere/worktree";
export const sessionGroupIssueUrl = "https://github.com/openchamber/openchamber/issues/5028";
export const sessionGroupFolder: SessionFolder = { id: "fixture-folder", name: "Fixture folder", sessionIds: [], createdAt: 1 };

const node = (id: string, directory: string, linked = false): SessionNode => ({
  children: [], worktree: null,
  session: {
    id, directory, projectID: sessionGroupProject.id, title: `Example conversation ${id}`, cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
    metadata: linked ? { openchamber: { linked_issues: [{ id: "openchamber/openchamber#5028", kind: "issue", number: 5028, title: "Worktree issue", url: sessionGroupIssueUrl, linkedAt: 1 }] } } : undefined,
  },
});

export type SessionGroupBranch = "empty" | "mobile-empty" | "loading" | "initializing" | "failed" | "folder" | "rename" | "archived" | "collapsed" | "limited" | "reference" | "hidden";

function state(branch: SessionGroupBranch, direction: "ltr" | "rtl" = "ltr") {
  const id = `session-group-section-${branch}${direction === "rtl" ? "-rtl" : ""}`;
  const folder = branch === "folder" || branch === "rename";
  const directory = branch === "reference" ? sessionGroupWorktree : branch === "archived" ? null : sessionGroupProject.path;
  const group: SessionGroup = {
    id, directory, folderScopeKey: directory, branch: branch === "reference" ? "refs/heads/worktree" : null,
    label: branch === "reference" ? "Long worktree name with an issue" : branch === "archived" ? "Archived" : "Main",
    isMain: branch !== "reference", isArchivedBucket: branch === "archived", description: null, worktree: null,
    sessions: branch === "limited" ? Array.from({ length: 4 }, (_, index) => node(`sample-${index + 1}`, sessionGroupProject.path))
      : branch === "reference" ? [node("linked", sessionGroupWorktree, true)] : [],
  };
  return { id, branch, folder, group, width: direction === "rtl" ? 215 : 320, direction };
}

export const sessionGroupSectionStates = [
  state("empty"), state("mobile-empty"), state("loading"), state("initializing"), state("failed"), state("folder"), state("rename"),
  state("archived"), state("collapsed"), state("limited"), state("reference"), state("hidden"), state("reference", "rtl"),
];

export const sessionGroupStateOf = (id: string) => sessionGroupSectionStates.find((state) => state.id === id) ?? sessionGroupSectionStates[0]!;

const noop = () => {};

export function sessionGroupProps(state: ReturnType<typeof sessionGroupStateOf>): SessionGroupSectionProps {
  const { id, group, branch } = state;
  return {
    group, groupKey: id, projectId: sessionGroupProject.id,
    renderBody: branch !== "hidden",
    hideGroupLabel: ["empty", "mobile-empty", "loading", "initializing", "failed", "folder", "rename", "hidden"].includes(branch),
    collapsedGroups: branch === "collapsed" ? new Set([id]) : new Set(),
    hideDirectoryControls: false, sessionBatchSize: branch === "limited" ? 2 : undefined,
    showMoreGroupSessions: noop, resetGroupSessionLimit: noop,
    mobileVariant: branch === "mobile-empty", alwaysShowActions: branch === "reference",
    activeProjectId: null, setActiveProjectIdOnly: noop, setSessionSwitcherOpen: noop, openNewSessionDraft: noop,
    pinnedSessionIds: new Set(), sessionOrderIndex: new Map(group.sessions.map((node, index) => [node.session.id, index])), expandedParents: new Set(),
    editingId: null, editingRowKey: null, editTitle: "", openSidebarMenuKey: null,
    setEditingId: noop, setEditingRowKey: noop, setEditTitle: noop, toggleParent: noop, setOpenSidebarMenuKey: noop,
    allowReselect: false, startFolderRename: noop, startSessionWorktreeMenuLoad: () => ({ cachedTargets: [], refreshTargets: Promise.resolve([]) }),
    onToggleCollapsedGroup: noop, folderRename: branch === "rename" ? { scopeKey: sessionGroupProject.path, folderId: sessionGroupFolder.id, draft: sessionGroupFolder.name } : null,
    setFolderRenameDraft: noop, clearFolderRename: noop,
  };
}

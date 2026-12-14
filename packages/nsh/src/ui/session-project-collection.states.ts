import type { ComponentProps } from "react";

import type { SessionProjectCollection as ReactCollection } from "@/components/session/sidebar/list/SessionProjectCollection";
import type { Session } from "@/lib/opencode/model";
import type { SessionProjectCollectionModel, SessionProjectCollectionProps } from "./session-project-collection";

export const projectCollectionStates = ["hidden", "visible", "retained", "recent", "search", "loading", "empty", "rtl", "default"] as const;
export type ProjectCollectionState = typeof projectCollectionStates[number];
export const collectionDirectory = "/fixture/collection";
export const collectionProject = { id: "fixture", label: "Fixture project", path: collectionDirectory, normalizedPath: collectionDirectory };
export const collectionSession: Session = {
  id: "fixture-session", title: "Review the fixture", directory: collectionDirectory, projectID: collectionProject.id,
  time: { created: 1, updated: 1 }, cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
};
type ReactProps = ComponentProps<typeof ReactCollection>;
const noop = () => {};
export const projectCollectionTopology = (state: ProjectCollectionState): ReactProps["topology"] => ({
  projects: state === "empty" || state === "default" ? [] : [collectionProject], knownDirectories: new Set([collectionDirectory]),
  availableWorktreesByProject: new Map(), worktreeMetadata: new Map(), gitBranches: new Map(),
  projectRepoStatus: new Map(), projectRootBranches: new Map(), lastRepoStatus: false, isVSCode: false,
});
export const projectCollectionView = (state: ProjectCollectionState): Omit<ReactProps["view"], "emptyState" | "searchEmptyState"> => ({
  isVisible: state !== "hidden" && state !== "retained", hasSessionSearchQuery: state === "search", searchText: state === "search" ? "absent" : "", searchScope: "titles",
  activeProjectId: collectionProject.id, showInlineArchived: false, useGroupedSections: true, homeDirectory: "/fixture", mobileVariant: state === "rtl",
  hideDirectoryControls: false, showOnlyMainWorkspace: false, isDesktopShellRuntime: false, projectSortOrder: state === "recent" ? "recent" : "manual",
  isSessionsLoading: state === "loading", isWorktreeTopologyLoading: state === "loading", unresolvedWorktreeProjectPaths: new Set(),
  projectView: { collapsedActivities: new Set(), collapsedProjects: new Set(), collapsedGroups: new Set(), workExpansion: { expandedByDefault: false, toggled: new Set() } },
  onSearchMatchCountChange: noop, onSearchStatusChange: noop,
});
export const projectCollectionActions: Omit<ReactProps["actions"], "renderProjectStatusIndicator"> = {
  rowActions: { allowReselect: false }, alwaysShowActions: false, setActiveProjectIdOnly: noop, setSessionSwitcherOpen: noop,
  openNewSessionDraft: noop, openNewWorktreeDialog: noop, openWorktreesPage: noop, openProjectEditDialog: noop, removeProject: noop, reorderProjects: noop,
  startSessionWorktreeMenuLoad: () => ({ cachedTargets: [], refreshTargets: Promise.resolve([]) }),
  initialActiveSessionByProject: new Map(), persistActiveSessionByProject: noop,
  projectViewActions: { toggleGroup: noop, toggleWork: noop, toggleProject: noop, setCollapsedActivities: noop },
};
export const collectionScrollerActions: SessionProjectCollectionProps["scrollerActions"] = {
  setSingleProjectId: noop,
  group: { showMoreGroupSessions: noop, resetGroupSessionLimit: noop, setActiveProjectIdOnly: noop, setSessionSwitcherOpen: noop, openNewSessionDraft: noop, onToggleCollapsedGroup: noop },
};
export function projectCollectionModel(state: ProjectCollectionState): SessionProjectCollectionModel {
  const sections = state === "empty" || state === "default" ? [] : [{ project: collectionProject, groups: [{
    id: "fixture-root", label: "Fixture project", branch: null, description: null, isMain: true,
    worktree: null, directory: collectionDirectory, sessions: state === "loading" ? [] : [{ session: collectionSession, children: [], worktree: null }],
  }] }];
  return {
    rowModel: { rows: state === "default" ? [{ kind: "empty", emptyKind: "sidebar", key: "sidebar-empty", estimateSize: 36 }] : [],
      selectionEntries: [], selectionDescendantIds: [], rowIndexByKey: state === "default" ? new Map([["sidebar-empty", 0]]) : new Map(), stickyHeaders: [], folderDropTargets: [],
      folderAuthorityByOwner: new Map(), sessionById: new Map(), folderOwnerKeyBySessionId: new Map(), selectionWorks: [],
      search: state === "search", searchMatchCount: 0 },
    sectionsForRender: sections, projectSections: sections, singleProjectMode: false, projectRepoStatus: new Map(),
    state: { editingId: null, openSidebarMenuKey: null, setOpenSidebarMenuKey: noop, visibleSessionCountByGroup: new Map(),
      collapsedActivityKeys: new Set(), setCollapsedActivityKeys: noop, visibleActivityCountByKey: new Map(), setVisibleActivityCountByKey: noop },
    groupProps: { collapsedGroups: new Set(), hideDirectoryControls: false, mobileVariant: state === "rtl", alwaysShowActions: false,
      activeProjectId: collectionProject.id, expandedParents: new Set(), editTitle: "", editingRowKey: null, folderRename: null,
      setFolderRenameDraft: noop, clearFolderRename: noop, setEditingId: noop, setEditingRowKey: noop, setEditTitle: noop,
      toggleParent: noop, allowReselect: false, startFolderRename: noop, startSessionWorktreeMenuLoad: projectCollectionActions.startSessionWorktreeMenuLoad,
      pinnedSessionIds: new Set(), sessionOrderIndex: new Map() },
  };
}

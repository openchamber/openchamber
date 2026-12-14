import type { SessionProjectListProps } from "@/components/session/sidebar/projects/SessionProjectScroller";
import type { SessionSidebarRow, SessionSidebarRowModel } from "@/components/session/sidebar/sessionSidebarRowModel";

type State = { id: string; width: number; dir: "ltr" | "rtl"; mobile: boolean; vscode: boolean; kind: "empty" | "search-empty" | "status" | "show" | "projects" | "single" | "top-match" | "search-more" | "folder"; status?: "loading" | "permission-denied" | "trust-paused" | "load-failed" | "initialization-failed"; rename?: boolean; archived?: boolean };
const state = (id: string, kind: State["kind"], changes: Partial<State> = {}): State => ({ id: `session-project-scroller-${id}`, kind, width: 320, dir: "ltr", mobile: false, vscode: false, ...changes });
export const sessionProjectScrollerStates = [
  state("base", "empty"), state("search-empty", "search-empty"), state("loading", "status", { status: "loading" }),
  state("load-failed", "status", { status: "load-failed" }), state("initialization-failed", "status", { status: "initialization-failed" }),
  state("permission-denied", "status", { status: "permission-denied" }), state("trust-paused", "status", { status: "trust-paused" }),
  state("show", "show"), state("projects", "projects"), state("single", "single"), state("top-match", "top-match"), state("search-more", "search-more"),
  state("narrow", "projects", { width: 190 }), state("rtl", "show", { dir: "rtl" }), state("mobile", "projects", { mobile: true }), state("vscode", "projects", { vscode: true }),
  state("folder", "folder"), state("folder-rename", "folder", { rename: true }), state("folder-archived", "folder", { archived: true }),
];
export const scrollerState = (id: string) => sessionProjectScrollerStates.find((entry) => entry.id === id) ?? sessionProjectScrollerStates[0];
const noOp = () => undefined;
const directory = "/workspace/chamber";
const fixtureGroup = { id: "main", label: "Main", branch: "main", description: null, isMain: true, worktree: null, directory, sessions: [] };
const fixtureArchived = { ...fixtureGroup, id: "archived", label: "Archived history", isMain: false, isArchivedBucket: true };
const fixtureFeature = { ...fixtureGroup, id: "feature", label: "Feature branch", branch: "feature", isMain: false, directory: `${directory}/feature` };
const fixtureSections = [
  { project: { id: "a", normalizedPath: directory, label: "The OpenChamber project with a long name" }, groups: [fixtureGroup, fixtureFeature, fixtureArchived] },
  { project: { id: "b", normalizedPath: "/workspace/second", label: "Second project" }, groups: [] },
];
const fixtureFolder = { id: "fixture-folder", name: "Release preparation", sessionIds: [], createdAt: 1783200000000 };
export const topMatchTitle = "Managed chat result";

function fixtureRows(current: State, shown: number): SessionSidebarRow[] {
  switch (current.kind) {
    case "status": return [{ kind: "status", key: "status", estimateSize: 28, group: fixtureGroup, groupKey: "a:main", flat: true,
      status: { state: current.status ?? "loading", canGrantAccess: current.status === "permission-denied", directory } }];
    case "show": return [{ kind: "show-control", key: "show-control", estimateSize: 28, containerKey: "activity:chats", more: true, fewer: shown > 0,
      currentCount: shown || 5, requestedCount: shown || 5, hiddenNodes: [], increment: 5, flat: true }];
    case "projects": return [
      ...fixtureSections.map((section): SessionSidebarRow => ({ kind: "project-header", key: `project-${section.project.id}`, estimateSize: 29, section, collapsed: section.project.id !== "a" })),
      ...[fixtureFeature, fixtureArchived].map((group): SessionSidebarRow => ({ kind: "group-header", key: group.id, estimateSize: 29, group,
        groupKey: `a:${group.id}`, projectId: "a", collapsed: true, empty: false, allSessions: [], depth: 0, mixed: false, detailed: false })),
    ];
    case "single": return [{ kind: "project-header", key: "project-b", estimateSize: 29, section: fixtureSections[1], collapsed: false }];
    case "folder": return [{
      kind: "folder-header", key: "folder", estimateSize: 29, group: fixtureGroup, folder: fixtureFolder, depth: 0, displayName: fixtureFolder.name,
      scopeKey: directory, scopeDirectory: directory, ownerKey: "project:a", nodes: [], activityNodes: [], projectId: "a",
      archived: current.archived === true, collapsed: true, empty: true, deleteSessions: [], subFolderCount: 0, memberCount: 0, dropEnabled: false, mixed: false,
    }];
    case "top-match": return [{ kind: "search-result", key: "top-match", estimateSize: 29,
      result: { sessionId: "fixture-chat", title: topMatchTitle, titleRanges: [], directory: null, archived: false, updatedAt: null, metadata: null, excerpt: null, moreMatches: 0 },
      context: { project: null, folderLabel: null, branchLabel: null, worktreeFolder: null, spaceLabel: null } }];
    case "search-more": return [{ kind: "search-archived-caption", key: "archived", estimateSize: 26 },
      { kind: "search-show-more", key: "show-archived", estimateSize: 26, section: "archived", hidden: 8 },
      { kind: "search-more", key: "load-more", estimateSize: 26, section: "archived" }];
    default: return [{ kind: "empty", key: "empty", estimateSize: 29, emptyKind: current.kind === "empty" ? "sidebar" : "search" }];
  }
}

export function scrollerFixtureInput(current: State, shown: number, setShown: (count: number) => void) {
  const rows = fixtureRows(current, shown);
  const search = current.kind === "search-more" || current.kind === "search-empty" || current.kind === "top-match";
  const rowModel: SessionSidebarRowModel = {
    rows, selectionEntries: [], selectionDescendantIds: [], rowIndexByKey: new Map(rows.map((item, index) => [item.key, index])),
    stickyHeaders: [], folderDropTargets: [], folderAuthorityByOwner: new Map(), sessionById: new Map(), folderOwnerKeyBySessionId: new Map(), selectionWorks: [],
    search, searchMatchCount: current.kind === "top-match" ? 1 : 0,
  };
  const model: Omit<SessionProjectListProps["model"], "emptyState" | "searchEmptyState"> = {
    rowModel, sectionsForRender: current.kind === "single" ? [fixtureSections[1]] : fixtureSections, projectSections: fixtureSections,
    singleProjectMode: current.kind === "single", projectRepoStatus: new Map([["a", true]]),
    state: {
      editingId: null, openSidebarMenuKey: null, setOpenSidebarMenuKey: noOp, visibleSessionCountByGroup: new Map(),
      collapsedActivityKeys: new Set(), setCollapsedActivityKeys: noOp,
      visibleActivityCountByKey: shown ? new Map([["activity:chats", shown]]) : new Map(),
      setVisibleActivityCountByKey: (update) => {
        const current = shown ? new Map([["activity:chats", shown]]) : new Map<string, number>();
        setShown((update instanceof Map ? update : update(current)).get("activity:chats") ?? 0);
      },
    },
    groupProps: {
      collapsedGroups: new Set(["a:feature", "a:archived"]), hideDirectoryControls: false, mobileVariant: current.mobile, alwaysShowActions: false,
      activeProjectId: "a", expandedParents: new Set(), editTitle: "", editingRowKey: null,
      folderRename: current.rename ? { folderId: fixtureFolder.id, draft: fixtureFolder.name, scopeKey: directory } : null,
      setFolderRenameDraft: noOp, clearFolderRename: noOp, setEditingId: noOp, setEditingRowKey: noOp, setEditTitle: noOp,
      toggleParent: noOp, allowReselect: false, onSessionSelected: noOp, startFolderRename: noOp,
      startSessionWorktreeMenuLoad: () => ({ cachedTargets: [], refreshTargets: Promise.resolve([]) }),
      pinnedSessionIds: new Set(), sessionOrderIndex: new Map(),
    },
  };
  const view: SessionProjectListProps["view"] = { homeDirectory: "/workspace", hasSessionSearchQuery: search, hideDirectoryControls: false,
    mobileVariant: current.mobile, alwaysShowActions: false, isVSCode: current.vscode, projectSortOrder: "manual" };
  const actions: Omit<SessionProjectListProps["actions"], "renderProjectStatusIndicator"> = {
    group: { showMoreGroupSessions: noOp, resetGroupSessionLimit: noOp, setActiveProjectIdOnly: noOp, setSessionSwitcherOpen: noOp, openNewSessionDraft: noOp, onToggleCollapsedGroup: noOp },
    toggleProject: noOp, setActiveProjectIdOnly: noOp, setSessionSwitcherOpen: noOp, openNewSessionDraft: noOp, openNewWorktreeDialog: noOp,
    openWorktreesPage: noOp, openProjectEditDialog: noOp, removeProject: noOp, reorderProjects: noOp, setSingleProjectId: noOp,
  };
  return { model, view, actions };
}

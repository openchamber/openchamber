import type { SessionProjectListProps } from "@/components/session/sidebar/projects/SessionProjectScroller";
import type { SessionSidebarRow, SessionSidebarRowModel } from "@/components/session/sidebar/sessionSidebarRowModel";
import type { SessionGroup, SessionNode } from "@/components/session/sidebar/types";

import type { SessionProjectScrollerActions } from "./session-project-scroller";

const stamp = Date.UTC(2026, 10, 10, 12);
const directory = "/work/chamber";
const project = { id: "chamber", label: "Chamber", normalizedPath: directory };
const node: SessionNode = {
  session: {
    id: "ses_chamber", projectID: project.id, directory,
    title: "جلسة طويلة لمراجعة المشروع مع الفريق",
    cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: stamp, updated: stamp },
  },
  children: [],
  worktree: null,
};
const group: SessionGroup = { id: "main", label: "Main", branch: "main", description: null, isMain: true, worktree: null, directory, sessions: [node] };
const feature: SessionGroup = {
  ...group, id: "feature", label: "Feature checkout", isMain: false, directory: `${directory}/feature`, sessions: [],
  worktree: { path: `${directory}/feature`, projectDirectory: directory, label: "Feature checkout", branch: "feature" },
};
const section = { project, groups: [group, feature] };

const groups = { depth: 0, empty: false, collapsed: false, allSessions: [node.session], mixed: false, detailed: false, projectId: project.id };
const session: SessionSidebarRow = {
  kind: "session", key: "session", estimateSize: 44, node, depth: 1, ownsWork: false,
  projectId: project.id, ownerProjectId: project.id, groupDirectory: directory, ownerKey: null,
  selectionScopeKey: null, archived: false, renderContext: "project", secondaryMeta: null,
};
const displayRows: readonly SessionSidebarRow[] = [
  { kind: "activity-header", key: "activity", activityKey: "work", label: "Current work", collapsed: false, estimateSize: 40 },
  { kind: "date-header", key: "today", day: { dayKey: "2026-11-10", dayStartMs: stamp, relation: "today", sameYear: true }, detailed: true, estimateSize: 28 },
  { kind: "date-header", key: "loose", day: null, detailed: false, estimateSize: 28 },
  { kind: "caption", key: "projects", caption: "projects", collapsed: false, estimateSize: 40 },
  { kind: "project-header", key: "project", section, collapsed: false, estimateSize: 40 },
  { ...groups, kind: "group-header", key: "group", estimateSize: 40, group, groupKey: "main" },
  { ...groups, kind: "group-header", key: "worktree", estimateSize: 44, group: feature, groupKey: "feature", collapsed: true },
  {
    kind: "folder-header", key: "folder", estimateSize: 40, group, scopeKey: directory, scopeDirectory: directory, ownerKey: null,
    folder: { id: "notes", name: "Notes", sessionIds: [node.session.id], createdAt: stamp }, displayName: "Notes",
    depth: 0, nodes: [node], activityNodes: [node], projectId: project.id, archived: false, collapsed: false,
    empty: false, deleteSessions: [], subFolderCount: 0, memberCount: 1, dropEnabled: false, mixed: false,
  },
  session,
  {
    kind: "draft", key: "draft", estimateSize: 44, projectId: project.id, depth: 0, mixed: false, detailed: false,
    draft: { id: "draft-notes", directory, projectId: project.id, text: "Finish the draft", mentions: [], attachments: [], createdAt: stamp, updatedAt: stamp },
  },
  {
    kind: "run", key: "run", estimateSize: 44, run: { key: "build", title: "Build checks", groupSlug: "build", lanes: [], fusions: [],
      memberIds: [node.session.id], providerIDs: ["openai"], variants: [], createdAt: stamp, lastActivity: stamp },
    depth: 0, laneNodes: [], blockingSessionIds: [], projectId: project.id, projectLabel: project.label, groupDirectory: directory,
    renderContext: "project", expansionKey: "run:build", expanded: false, detailed: false,
  },
  { kind: "remote-session", key: "remote", estimateSize: 40, depth: 0, mixed: false, remote: { id: "ses_remote", title: "Remote build", machineName: "Builder", serverId: null, pin: null } },
  { kind: "show-control", key: "show", estimateSize: 36, more: true, fewer: true, hiddenNodes: [], containerKey: "main", currentCount: 5, requestedCount: 5, increment: 5, detailed: true, depth: 1 },
  { kind: "status", key: "access", estimateSize: 36, status: { state: "permission-denied", directory, canGrantAccess: true }, group, groupKey: "main", flat: true },
  { kind: "status", key: "loading", estimateSize: 36, status: { state: "loading", directory, canGrantAccess: false }, group, groupKey: "main", depth: 1 },
  { kind: "status", key: "failed", estimateSize: 36, status: { state: "load-failed", directory, canGrantAccess: false }, group, groupKey: "main", detailed: true, depth: 1 },
  { kind: "empty", key: "empty-section", estimateSize: 26, emptyKind: "section", depth: 1 },
  { kind: "empty", key: "empty-loading", estimateSize: 26, emptyKind: "section-loading" },
  { kind: "empty", key: "empty-failed", estimateSize: 26, emptyKind: "section-failed" },
  { kind: "empty", key: "empty-archived", estimateSize: 26, emptyKind: "archived" },
  { kind: "page", key: "ignored-page", estimateSize: 0, pageId: "notes", open: true },
];

const searchRows: readonly SessionSidebarRow[] = [
  {
    kind: "search-result", key: "result", estimateSize: 44,
    result: { sessionId: node.session.id, title: node.session.title, titleRanges: [], directory, archived: false, updatedAt: null, metadata: null, excerpt: null, moreMatches: 0 },
    context: { project: null, branchLabel: null, folderLabel: null, worktreeFolder: null, spaceLabel: null },
  },
  { kind: "search-more", key: "search-more", estimateSize: 44, section: "active" },
  { kind: "search-archived-caption", key: "archived", estimateSize: 24 },
  { kind: "search-show-more", key: "search-show", estimateSize: 44, section: "archived", hidden: 2 },
];

export const mobileSessionListStates = [
  { id: "mobile-session-list-base", width: 440, height: 960, direction: "ltr", rows: displayRows },
  { id: "mobile-session-list-narrow", width: 240, height: 460, direction: "ltr", rows: displayRows.slice(4, 12) },
  { id: "mobile-session-list-rtl", width: 340, height: 520, direction: "rtl", rows: displayRows.slice(0, 9) },
  { id: "mobile-session-list-search", width: 420, height: 300, direction: "ltr", rows: searchRows },
  { id: "mobile-session-list-empty", width: 340, height: 180, direction: "ltr", rows: [{ kind: "empty", key: "sidebar", estimateSize: 26, emptyKind: "sidebar" }] },
  { id: "mobile-session-list-search-empty", width: 340, height: 180, direction: "ltr", rows: [{ kind: "empty", key: "search", estimateSize: 26, emptyKind: "search" }] },
] as const satisfies readonly { id: string; width: number; height: number; direction: "ltr" | "rtl"; rows: readonly SessionSidebarRow[] }[];

export type ListState = typeof mobileSessionListStates[number];
export const noAction = () => {};

export function rowModel(rows: readonly SessionSidebarRow[]): SessionSidebarRowModel {
  return {
    rows,
    selectionEntries: [],
    selectionDescendantIds: [],
    rowIndexByKey: new Map(rows.map((row, index) => [row.key, index])),
    stickyHeaders: [],
    folderDropTargets: [],
    folderAuthorityByOwner: new Map(),
    sessionById: new Map([[node.session.id, node.session]]),
    folderOwnerKeyBySessionId: new Map(),
    selectionWorks: [],
    search: rows.some((row) => row.kind.startsWith("search") || row.kind === "empty" && row.emptyKind === "search"),
    searchMatchCount: rows.filter((row) => row.kind === "search-result").length,
  };
}

export function makeListProps(rows: readonly SessionSidebarRow[], emit: (event: string) => void) {
  const view: SessionProjectListProps["view"] = {
    homeDirectory: "/work", hasSessionSearchQuery: false, hideDirectoryControls: false,
    mobileVariant: true, alwaysShowActions: false, isVSCode: false, projectSortOrder: "manual",
  };
  const group = {
    showMoreGroupSessions: (key: string, current: number, increment?: number) => emit(`show:${key}:${current}:${increment}`),
    resetGroupSessionLimit: (key: string) => emit(`reset:${key}`),
    setActiveProjectIdOnly: (id: string) => emit(`active:${id}`),
    setSessionSwitcherOpen: noAction,
    openNewSessionDraft: noAction,
    onToggleCollapsedGroup: (key: string) => emit(`group:${key}`),
  };
  const actions: SessionProjectScrollerActions = {
    group, setActiveProjectIdOnly: group.setActiveProjectIdOnly,
    setSessionSwitcherOpen: noAction,
    openNewSessionDraft: (options) => emit(`draft:${options?.selectedProjectId}:${options?.directoryOverride}:${options?.lead === true}`),
    toggleProject: (id) => emit(`project:${id}`),
    openNewWorktreeDialog: noAction, openWorktreesPage: noAction, openProjectEditDialog: noAction,
    removeProject: (id) => emit(`remove:${id}`), reorderProjects: noAction, setSingleProjectId: noAction,
  };
  const model: Omit<SessionProjectListProps["model"], "emptyState" | "searchEmptyState"> = {
    rowModel: rowModel(rows), sectionsForRender: [section], projectSections: [section], singleProjectMode: false,
    projectRepoStatus: new Map([[project.id, true]]),
    search: { query: "project", author: "any", loadMore: (name) => emit(`load:${name}`), showMore: (name) => emit(`reveal:${name}`) },
    state: {
      editingId: null, openSidebarMenuKey: null, setOpenSidebarMenuKey: noAction,
      visibleSessionCountByGroup: new Map(), collapsedActivityKeys: new Set(), setCollapsedActivityKeys: noAction,
      visibleActivityCountByKey: new Map(), setVisibleActivityCountByKey: noAction,
    },
    groupProps: {
      activeProjectId: project.id, collapsedGroups: new Set(), hideDirectoryControls: false, mobileVariant: true, alwaysShowActions: false,
      expandedParents: new Set(), editTitle: "", editingRowKey: null, folderRename: null, setFolderRenameDraft: noAction,
      clearFolderRename: noAction, setEditingId: noAction, setEditingRowKey: noAction, setEditTitle: noAction,
      toggleParent: (id) => emit(`parent:${id}`), allowReselect: false, onSessionSelected: noAction,
      startFolderRename: noAction, startSessionWorktreeMenuLoad: () => ({ cachedTargets: [], refreshTargets: Promise.resolve([]) }),
      pinnedSessionIds: new Set(), sessionOrderIndex: new Map(),
    },
  };
  return { model, view, actions };
}

import { effect, signal, untracked, type Accessor } from "nsh";
import { touchType } from "../../host/touch-type";

import type { SessionNode } from "@/components/session/sidebar/types";
import {
  resolveSessionWorktreeMenuProject,
  startSessionWorktreeMenuLoad,
  type StartSessionWorktreeMenuLoadArgs,
} from "@/components/session/sidebar/sessionWorktreeMenu";
import { publishSessionWorktreeMenuLoader } from "@/components/session/sidebar/sessionWorktreeMenuLoader";
import { recordWorktreesSeen } from "@/components/session/sidebar/projects/worktreeFirstSeen";
import { isPinnedZoneRowKey, PROJECTS_CAPTION_COLLAPSE_KEY, type SessionSidebarRow } from "@/components/session/sidebar/sessionSidebarRowModel";
import { saveSidebarSections, useSidebarSectionsUiStore } from "@/components/session/sidebar/sections/sectionActions";
import { CHAT_DRAFT_PROJECT_ID } from "@/lib/chatDirectoryRoots";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { refreshGlobalSessions } from "@/stores/useGlobalSessionsStore";
import { resolveProjectRef } from "@/lib/worktreeSessionCreator";
import {
  listProjectWorktrees,
  partitionWorktreesByRegisteredProject,
  worktreeMapsEqual,
} from "@/lib/worktrees/worktreeManager";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionFoldersStore } from "@/stores/useSessionFoldersStore";
import { setSidebarBlockDrag } from "@/components/session/sidebar/list/blockDrag";
import { useOpenSidebarTargets } from "@/components/session/sidebar/list/useOpenSidebarTargets";
import { buildSessionSidebarRowModel } from "@/components/session/sidebar/sessionSidebarRowModel";
import { traitsOf } from "@/lib/locations/traits";
import { isCapacitorApp } from "@/lib/platform";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import type { SearchScope } from "@/lib/search/omniQuery";

import type { SessionFoldersView } from "../../ui/session-bulk-actions";
import { retainSidebarRows } from "../../ported/components/session/sidebar/retainSidebarRows";
import { rawWorktreesByProjectRef } from "../worktrees/worktree-topology";
import { memo, select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { trace, tracing } from "../../testbuild/trace";
import type { SessionProjectCollectionModel, SessionProjectCollectionProps } from "../../ui/session-project-collection";
import type { SessionProjectScrollerActions, SessionProjectScrollerModel } from "../../ui/session-project-scroller";
import type { SessionSidebarProps } from "../../ui/session-sidebar";
import type { SessionTreeItemProps } from "../../ui/session-tree-item";
import type { DraftOptions } from "./actions";
import type { SidebarNative } from "./native-source";
import type { sidebarProjectView } from "./project-view";
import { sidebarBlockDrag } from "./block-drag";
import { sidebarRowBindings, sessionTreeItemFolders } from "./row-bindings";
import type { SidebarPages } from "./pages";
import { projectActions, projectNames } from "./project-actions";
import { sidebarSessionActions } from "./session-actions";
import { SidebarWorktreeWorkRow } from "./worktree-work";
import { sidebarSearchRow } from "./search-rows";
import { isGroupWork } from "./collection-model";
import { sidebarSources } from "./collection-sources";

type Topology = NonNullable<SessionSidebarProps["topology"]>;
export type SidebarProject = Topology["projects"][number] & { online?: boolean };
type ScrollerActions = SessionProjectCollectionProps["scrollerActions"];
type Row<K extends SessionSidebarRow["kind"]> = Extract<SessionSidebarRow, { kind: K }>;

export type SidebarCollectionInput = {
  native: Accessor<SidebarNative | null>;
  projects: Accessor<SidebarProject[]>;
  activeProjectId: Accessor<string | null>;
  homeDirectory: Accessor<string | null>;
  searching: Accessor<boolean>;
  isVisible: Accessor<boolean>;
  /** The trimmed query and the effective scope, React's `view.searchText` and `view.searchScope`. */
  searchText: Accessor<string>;
  searchScope: Accessor<SearchScope>;
  mobileVariant: Accessor<boolean>;
  pages: SidebarPages;
  view: ReturnType<typeof sidebarProjectView>;
  onSessionSelected?: (sessionId: string) => void;
  setActiveProjectIdOnly: (id: string) => void;
  setSessionSwitcherOpen: (open: boolean) => void;
  openNewSessionDraft: (options: DraftOptions) => void;
};
const ignore = (): undefined => undefined;

type GroupProps = SessionProjectCollectionModel["groupProps"];
type ListedChildrenFor = (node: SessionNode) => readonly SessionNode[];

type TreeItemExtras = { listedChildrenFor: ListedChildrenFor } & ReturnType<typeof sidebarSessionActions>
  & Required<Pick<SessionTreeItemProps, "rowBindings" | "createFolder" | "expandParentFolder">>;

const withTreeItemExtras = (props: GroupProps, extras: TreeItemExtras): GroupProps => {
  const extended: GroupProps & TreeItemExtras = { ...props, ...extras };
  return extended;
};

const arrayMove = <T,>(list: readonly T[], from: number, to: number): T[] => {
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
};

type ScrollerExtras = Pick<SessionProjectScrollerModel, "orderedPickerProjects" | "pages" | "savedSectionIds" | "editingSection" | "isWorktreeWork" | "isPinnedZoneRow" | "worktreeWorkRow" | "searchRow" | "projectLabel" | "projectDescription">;
const withScrollerExtras = (model: SessionProjectCollectionModel, extras: ScrollerExtras): SessionProjectCollectionModel => {
  const extended: SessionProjectCollectionModel & ScrollerExtras = { ...model, ...extras };
  return extended;
};
const toggledKey = (current: ReadonlySet<string>, key: string): Set<string> => {
  const next = new Set(current);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
};

export function sidebarCollection(input: SidebarCollectionInput) {
  const sources = sidebarSources(input);
  const {
    nativeActivity, readAhead, sidebarGrouping, projectSections, sectionsForRender, zones, showSubagentSessions, search, folders,
    collapsedGroups, pinnedSessionIds, sessionOrderIndex, groupStatusByKey, ownership, sessionBatchSize, runIndex, remote,
    worktreesByProject, projectRootBranches, projectRepoStatus, listedChildrenFor, sessionActions, toggleGroupOrWork, loads, starts,
    knownDirectories, worktreeMetadata, branches, lists, collection, order,
  } = sources;
  const rowBindings = sidebarRowBindings(nativeActivity, () => {
    const { selectionEntries, selectionDescendantIds } = untracked(rowModel);
    return { entries: selectionEntries, descendantIds: selectionDescendantIds };
  }, readAhead);

  const projectDisplayMode = select(useSessionDisplayStore, (state) => state.projectDisplayMode);
  const savedSingleProjectId = select(useSessionDisplayStore, (state) => state.singleProjectId);
  const singleProjectMode = memo(() => !isCapacitorApp() && projectDisplayMode() === "single" && sidebarGrouping() !== "time");
  const singleProjectId = memo((): string | null => {
    if (!singleProjectMode()) return null;
    const ids = projectSections().map((section) => section.project.id);
    return [savedSingleProjectId(), input.activeProjectId()].find((id) => id !== null && ids.includes(id)) ?? ids[0] ?? null;
  });
  const pickerProjects = memo(() => {
    const projects = sectionsForRender().map((section) => section.project);
    const foreign = (project: SidebarProject) => traitsOf(project.normalizedPath).foreignDisk;
    return [...projects.filter((project) => !foreign(project)), ...projects.filter(foreign)];
  });

  const visibleSessionCountByGroup = signal(new Map<string, number>());
  const visibleActivityCountByKey = signal(new Map<string, number>());
  effect(() => {
    const { collapsedGroups: groups, collapsedProjects } = input.view.state();
    visibleSessionCountByGroup.update((current) => {
      const kept = [...current].filter(([key]) => !groups.has(key) && ![...collapsedProjects].some((projectId) => key.startsWith(`${projectId}:`)));
      return kept.length === current.size ? current : new Map(kept);
    });
  });
  const openTargets = useHook(() => useOpenSidebarTargets(collection().nestedSessionIds));
  const openNestedSessionId = memo(() => openTargets().openNestedSessionId);
  const blockDrag = sidebarBlockDrag({
    projectIds: () => sectionsForRender().map((section) => section.project.id),
    blocks: zones.blocks,
    saved: input.view.state,
  });
  const editingId = signal<string | null>(null);
  const editingRowKey = signal<string | null>(null);
  const editTitle = signal("");
  const openSidebarMenuKey = signal<string | null>(null);
  const folderRename = signal<{ scopeKey: string; folderId: string; draft: string } | null>(null);

  const rowModel = memo(() => retainSidebarRows(buildSessionSidebarRowModel({
    mode: input.searching() ? "search" : "normal",
    sections: sectionsForRender(),
    authoritativeSections: projectSections(),
    chatGroup: zones.chatGroup(),
    pinnedItems: zones.pinnedItems(),
    pinnedWorktrees: zones.pinnedWorktrees(),
    workEntries: zones.workEntries(),
    movedSessionIds: zones.moved().sessionIds,
    movedGroupKeys: zones.moved().groupKeys,
    detailedZoneRows: zones.detailedZoneRows(),
    showSubagentSessions: showSubagentSessions(),
    ...search.rowArgs(),
    foldersMap: folders.foldersMap(),
    remoteSessions: folders.remoteSessions(),
    homeDirectory: input.homeDirectory(),
    collapsedProjects: blockDrag.collapsedProjects(),
    collapsedGroups: collapsedGroups(),
    collapsedFolders: folders.collapsedFolderIds(),
    collapsedActivities: blockDrag.collapsedActivities(),
    expandedParents: input.view.expandedParents(),
    visibleCountByContainer: new Map([...visibleSessionCountByGroup(), ...visibleActivityCountByKey()]),
    pinnedSessionIds: pinnedSessionIds(),
    sessionOrderIndex: sessionOrderIndex(),
    groupStatusByKey: groupStatusByKey(),
    folderAuthorityByOwner: folders.authorityByOwner(),
    sessionOwnerById: ownership().bySessionId,
    activeProjectId: input.activeProjectId(),
    singleProjectMode: singleProjectMode(),
    singleProjectId: singleProjectId(),
    showOnlyMainWorkspace: false,
    hideDirectoryControls: false,
    projectsCaption: true,
    projectsCaptionAtTop: blockDrag.movesSections(),
    sessionBatchSize: sessionBatchSize() ?? undefined,
    openNestedSessionId: openNestedSessionId(),
    runIndex: runIndex(),
    machineNodes: remote().machineNodes,
    liveSpaceIds: remote().liveSpaceIds,
    timelineTodayStart: zones.timelineTodayStart(),
    timeEntries: zones.timeEntries(),
    draftsByGroupKey: zones.draftsByGroupKey(),
    worktreeArchiveAnchors: zones.worktreeArchiveAnchors(),
    blocks: zones.blocks(),
  }), { temporary: blockDrag.active(), showSubagentSessions: showSubagentSessions(), liveSectionKeys: zones.liveSectionKeys() }));

  effect(() => {
    const rows = rowModel().rows;
    const groups = untracked(() => input.view.state().collapsedGroups);
    const folderIds = untracked(folders.collapsedFolderIds);
    for (const row of rows) {
      if (row.kind === "group-header" && row.empty && groups.has(row.groupKey)) untracked(() => input.view.actions.toggleGroup(row.groupKey));
      else if (row.kind === "folder-header" && row.memberCount === 0 && row.empty && folderIds.has(row.folder.id)) useSessionFoldersStore.getState().toggleFolderCollapse(row.folder.id);
    }
  });

  const handleSessionWorktreeMenuLoad = (args: StartSessionWorktreeMenuLoadArgs) => {
    const projects = untracked(input.projects);
    const resolvedProject = resolveSessionWorktreeMenuProject(args, {
      projects,
      resolveProject: resolveProjectRef,
    });
    return startSessionWorktreeMenuLoad(args, {
      projects,
      getCurrentProjects: () => useProjectsStore.getState().projects,
      rawWorktreesByProjectRef,
      getPublishedWorktreesByProject: () => {
        const published = useSessionUIStore.getState().availableWorktreesByProject;
        return published.size > 0 ? published : untracked(worktreesByProject);
      },
      resolveProject: resolveProjectRef,
      listProjectWorktrees,
      partitionWorktreesByRegisteredProject,
      worktreeMapsEqual,
      recordWorktreesSeen,
      publishTopology: (next) => {
        useSessionUIStore.setState(next);
      },
      getRuntimeKey,
      now: () => Date.now(),
      projectRootBranch: resolvedProject ? (untracked(projectRootBranches).get(resolvedProject.id) ?? null) : null,
    });
  };
  effect(() => publishSessionWorktreeMenuLoader(handleSessionWorktreeMenuLoad));

  const editingSection = select(useSidebarSectionsUiStore, (state) => state.draft !== null);
  const model = memo((): SessionProjectCollectionModel => withScrollerExtras({
    rowModel: rowModel(),
    search: search.presentation(),
    sectionsForRender: sectionsForRender(),
    projectSections: projectSections(),
    singleProjectMode: singleProjectMode(),
    projectRepoStatus: projectRepoStatus(),
    state: {
      editingId: editingId(),
      get openSidebarMenuKey() { return openSidebarMenuKey(); },
      setOpenSidebarMenuKey: openSidebarMenuKey.set,
      visibleSessionCountByGroup: visibleSessionCountByGroup(),
      collapsedActivityKeys: input.view.state().collapsedActivities,
      setCollapsedActivityKeys: input.view.actions.setCollapsedActivities,
      visibleActivityCountByKey: visibleActivityCountByKey(),
      setVisibleActivityCountByKey: (update) => visibleActivityCountByKey.set(update instanceof Map ? update : update(untracked(visibleActivityCountByKey))),
    },
    groupProps: withTreeItemExtras({
      collapsedGroups: collapsedGroups(),
      hideDirectoryControls: false,
      mobileVariant: input.mobileVariant(),
      alwaysShowActions: input.mobileVariant() || touchType(),
      activeProjectId: input.activeProjectId(),
      pinnedSessionIds: pinnedSessionIds(),
      sessionOrderIndex: sessionOrderIndex(),
      expandedParents: input.view.expandedParents(),
      editingRowKey: editingRowKey(),
      editTitle: editTitle(),
      setEditingId: editingId.set,
      setEditingRowKey: editingRowKey.set,
      setEditTitle: editTitle.set,
      toggleParent: input.view.toggleParent,
      allowReselect: false,
      onSessionSelected: input.onSessionSelected,
      startFolderRename: (scopeKey: string, folder: { id: string; name: string }) => folderRename.set({ scopeKey, folderId: folder.id, draft: folder.name }),
      startSessionWorktreeMenuLoad: handleSessionWorktreeMenuLoad,
      folderRename: folderRename(),
      setFolderRenameDraft: (draft: string) => folderRename.update((current) => current ? { ...current, draft } : null),
      clearFolderRename: () => folderRename.set(null),
    }, { listedChildrenFor, ...sessionActions, rowBindings, ...sessionTreeItemFolders }),
  }, {
    orderedPickerProjects: pickerProjects(),
    pages: zones.pageById(),
    savedSectionIds: zones.savedSectionIds(),
    editingSection: editingSection(),
    isWorktreeWork: isGroupWork,
    isPinnedZoneRow: isPinnedZoneRowKey,
    worktreeWorkRow: SidebarWorktreeWorkRow,
    searchRow: sidebarSearchRow,
    ...projectNames,
  }));

  const group: ScrollerActions["group"] = {
    showMoreGroupSessions: (groupId: string, currentVisibleCount: number, increment = 7) => {
      visibleSessionCountByGroup.update((current) => new Map(current).set(groupId, currentVisibleCount + increment));
    },
    resetGroupSessionLimit: (groupId: string) => visibleSessionCountByGroup.update((current) => {
      if (!current.has(groupId)) return current;
      const next = new Map(current);
      next.delete(groupId);
      return next;
    }),
    setActiveProjectIdOnly: input.setActiveProjectIdOnly,
    setSessionSwitcherOpen: input.setSessionSwitcherOpen,
    openNewSessionDraft: input.openNewSessionDraft,
    onToggleCollapsedGroup: toggleGroupOrWork,
  };
  const forgetActivityCount = (containerKey: string) => visibleActivityCountByKey.update((current) => {
    if (!current.has(containerKey)) return current;
    const next = new Map(current);
    next.delete(containerKey);
    return next;
  });
  const visibility: Pick<SessionProjectScrollerActions, "toggleActivity" | "toggleCaption" | "changeVisibleCount"> = {
    toggleActivity: (row: Row<"activity-header">) => {
      if (!row.collapsed) {
        const containerKey = `activity:${row.activityKey}`;
        group.resetGroupSessionLimit(containerKey);
        forgetActivityCount(containerKey);
      }
      input.view.actions.setCollapsedActivities((current) => toggledKey(current, row.activityKey));
    },
    toggleCaption: (row: Row<"caption">) => {
      const key = row.caption === "projects" ? PROJECTS_CAPTION_COLLAPSE_KEY : row.caption;
      input.view.actions.setCollapsedActivities((current) => toggledKey(current, key));
    },
    changeVisibleCount: (row: Row<"show-control">, control: "more" | "fewer") => {
      if (row.containerKey.startsWith("activity:")) {
        visibleActivityCountByKey.update((current) => {
          const next = new Map(current);
          if (control === "more") next.set(row.containerKey, row.currentCount + row.increment);
          else next.delete(row.containerKey);
          return next;
        });
      } else if (control === "more") group.showMoreGroupSessions(row.containerKey, row.currentCount, row.increment);
      else group.resetGroupSessionLimit(row.containerKey);
    },
  };
  const scrollerActions: ScrollerActions = {
    onVisibleSessionRow: loads.onVisibleSessionRow,
    onBlockDragChange: setSidebarBlockDrag,
    retryStatus: () => {
      loads.retry();
      starts.recheck();
      void refreshGlobalSessions().catch(ignore);
    },
    setSingleProjectId: (projectId: string) => useSessionDisplayStore.getState().setSingleProjectId(projectId),
    group,
    ...visibility,
    toggleFolder: folders.actions.toggleFolder,
    createFolder: folders.actions.createFolder,
    renameFolder: folders.actions.renameFolder,
    deleteFolder: folders.actions.deleteFolder,
    removeFolderFromSections: folders.actions.removeFolderFromSections,
    dropSessionIntoFolder: folders.actions.dropSessionIntoFolder,
    get confirmFolderDeletion() { return folders.actions.confirmFolderDeletion; },
    defaultChatProjectId: CHAT_DRAFT_PROJECT_ID,
    // React's SessionProjectScroller drag end: a moved section, or a project moved inside a
    // custom section, keeps its new place in the saved sidebar sections.
    moveSection: (id: string, target: string) => {
      const sections = useSessionDisplayStore.getState().sections;
      const from = sections.findIndex((entry) => entry.id === id);
      const to = sections.findIndex((entry) => entry.id === target);
      if (from >= 0 && to >= 0) saveSidebarSections(arrayMove(sections, from, to));
    },
    moveSectionProject: (section: string, from: string, to: string) => {
      saveSidebarSections(useSessionDisplayStore.getState().sections.map((entry) => {
        if (entry.kind !== "custom" || entry.id !== section) return entry;
        const ids = entry.filter.projectIds;
        const fromIndex = ids.indexOf(from);
        const toIndex = ids.indexOf(to);
        return fromIndex >= 0 && toIndex >= 0 ? { ...entry, filter: { ...entry.filter, projectIds: arrayMove(ids, fromIndex, toIndex) } } : entry;
      }));
    },
  };
  Object.defineProperties(scrollerActions, Object.getOwnPropertyDescriptors(projectActions()));

  const topology = memo((): Topology => ({
    projects: input.projects(),
    availableWorktreesByProject: worktreesByProject(),
    knownDirectories: knownDirectories(),
    isVSCode: false,
    worktreeMetadata: worktreeMetadata(),
    gitBranches: branches(),
    projectRepoStatus: projectRepoStatus(),
    projectRootBranches: projectRootBranches(),
    lastRepoStatus: false,
  }));

  // Look runs with trace=sidebar: every stage of the row pipeline, from the native lists to the rows.
  // Loose reads on purpose: a trace must never be what breaks the type check.
  if (tracing("sidebar")) {
    const loose = (value: unknown) => value as Record<string, unknown> & { length?: number };
    effect(() => trace("sidebar", "projects", input.projects().map((project) => ({ id: project.id, path: project.path, normalized: project.normalizedPath }))));
    effect(() => {
      const value = loose(lists());
      const sessions = (value.sessions ?? []) as Array<{ directory?: string | null }>;
      trace("sidebar", "native-lists", {
        sessions: sessions.length,
        byDirectory: sessions.reduce<Record<string, number>>((counts, session) => {
          const key = session.directory ?? "(none)";
          counts[key] = (counts[key] ?? 0) + 1;
          return counts;
        }, {}),
        loadedDirectories: value.loadedDirectories,
        keys: Object.keys(value),
      });
    });
    effect(() => trace("sidebar", "known-directories", knownDirectories()));
    effect(() => {
      const value = loose(collection());
      trace("sidebar", "collection", {
        sessions: (value.sessions as unknown[] | undefined)?.length,
        roots: (value.rootSessions as unknown[] | undefined)?.length,
        authoritative: value.hasAuthoritativeGlobalSessions,
      });
    });
    effect(() => trace("sidebar", "project-sections", projectSections().map((section) => ({
      project: section.project.id,
      groups: section.groups.map((group) => ({ id: group.id, sessions: (loose(group).sessions as unknown[] | undefined)?.length })),
    }))));
    effect(() => trace("sidebar", "sections-for-render", sectionsForRender().map((section) => ({ project: section.project.id, groups: section.groups.length }))));
    effect(() => {
      const rows = rowModel().rows as ReadonlyArray<{ kind: string; key: string }>;
      const kinds = rows.reduce<Record<string, number>>((counts, row) => {
        counts[row.kind] = (counts[row.kind] ?? 0) + 1;
        return counts;
      }, {});
      trace("sidebar", "row-model", { rows: rows.length, kinds, first: rows.slice(0, 25).map((row) => `${row.kind}:${row.key}`) });
    });
  }

  const sessionFolders: SessionFoldersView = {
    get foldersMap() { return folders.foldersMap(); },
    createFolder: (scopeKey, name) => useSessionFoldersStore.getState().createFolder(scopeKey, name),
    addSessionsToFolder: (scopeKey, folderId, sessionIds) => useSessionFoldersStore.getState().addSessionsToFolder(scopeKey, folderId, sessionIds),
    removeSessionsFromFolders: (scopeKey, sessionIds) => useSessionFoldersStore.getState().removeSessionsFromFolders(scopeKey, sessionIds),
  };

  return { topology, model, scrollerActions, holdProjectOrder: sources.holdProjectOrder, sessionFolders, projectSortOrder: order, searchStatus: search.status, searchTotalCount: search.totalCount, draftMatchCount: zones.draftMatchCount };
}

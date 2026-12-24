import { cleanup, effect, platform, signal, untracked } from "nsh";
import type { Accessor } from "nsh";

import { getProjectLabel } from "@/apps/mobilePaths";
import type { ProjectEntry } from "@/lib/api/types";
import { normalizePath } from "@/lib/pathNormalization";
import { searchScopeQuery, type SearchScope } from "@/lib/search/omniQuery";
import { formatShortcutOnPlatform } from "@/lib/shortcuts/combo";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import { selectHasChats } from "@/apps/mobileSessionFields";
import { useMobileSidebarRowsStore } from "@/apps/mobileSidebar/mobileSidebarState";
import { effectiveSearchScope, useSearchScopes } from "@/components/search/searchScopes";
import { useSearchFailureText } from "@/components/search/searchStatusText";
import { sortProjectsByOrder } from "@/components/session/sidebar/list/projectSort";
import { canAddSidebarSection, clearSidebarFocus, closePinListRequest, closePinToRequest, createPinListWithSection, requestNewPinList, setSidebarSectionHidden, useSidebarSectionsUiStore } from "@/components/session/sidebar/sections/sectionActions";
import { SIDEBAR_PIN_LISTS_MAX } from "@/lib/sidebarSections";
import { useLeadAvatarPicks } from "@/sync/lead-avatar-picks";
import { pickLeadAvatar } from "@/sync/session-lead";
import { GLOBAL_SESSIONS_FULL_REFRESH_INTERVAL_MS } from "@/hooks/useGlobalSessionsPolling";
import { useHasNativeSessionBanners } from "@/hooks/useHasNativeSessionBanners";
import { updateDesktopSettings } from "@/lib/persistence";
import { sessionEvents } from "@/lib/sessionEvents";
import { refreshGlobalSessionsWhenShown, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useConfigStore } from "@/stores/useConfigStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { resolveSidebarGrouping, useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useUIStore } from "@/stores/useUIStore";
import { seedGlobalSessionStatusFromHost } from "@/sync/host-session-status-seed";
import { markAllSessionsViewed } from "@/sync/notification-store";
import { useHasUnreadSession } from "@/sync/session-unread";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { closeLeadAppearance, useLeadAppearanceRequest } from "../../ported/components/session/leadAppearanceRequest";
import { useProjectsInSidebarOrder } from "../../ported/components/session/sidebar/list/useProjectsInSidebarOrder";
import { filesystemHome } from "../../sources/filesystem-home";
import { memo, select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { shallow } from "../../state/zustand-shallow";
import type { MobileSessionsSheetProps } from "../../ui/mobile-sessions-sheet";
import { sidebarActions } from "../sidebar/actions";
import type { DraftOptions } from "../sidebar/actions";
import { sidebarPages } from "../sidebar/pages";
import { sidebarCollection } from "../sidebar/collection";
import type { SidebarProject } from "../sidebar/collection";
import { workspaceNative } from "../sidebar/native-source";
import type { SidebarNative } from "../sidebar/native-source";
import { sidebarProjectView } from "../sidebar/project-view";
import { sidebarSearchRow } from "../sidebar/search-rows";

type SheetProjects = NonNullable<MobileSessionsSheetProps["projects"]>;
type SidebarProps = NonNullable<MobileSessionsSheetProps["sidebarProps"]>;
type ListProps = NonNullable<MobileSessionsSheetProps["listProps"]>;
type SheetSettings = NonNullable<MobileSessionsSheetProps["settings"]>;

export type MobileSessionsInput = {
  native?: SidebarNative;
  isOpen: () => boolean;
  onSelectSession?: (sessionId: string) => void;
  onNewSession?: (options: DraftOptions) => void;
  onProjectChange?: (projectId: string, path: string) => void;
};

export type MobileSessionsData = {
  projects: Accessor<SheetProjects>;
  sidebarProps: Accessor<SidebarProps>;
  listProps: Accessor<ListProps>;
  sessionWorkEnabled: Accessor<boolean>;
  settingsShortcut: Accessor<string | undefined>;
  reorderProjects: (from: number, to: number) => void;
  openNewSessionDraft: NonNullable<MobileSessionsSheetProps["openNewSessionDraft"]>;
  manualProjects: Accessor<SheetProjects>;
  hasChats: Accessor<boolean>;
  attentionFocus: Accessor<string | null>;
  clearAttentionFocus: () => void;
  settings: Accessor<SheetSettings>;
  setSettings: (patch: Partial<SheetSettings>) => void;
  customSections: Accessor<NonNullable<MobileSessionsSheetProps["customSections"]>>;
  setSectionHidden: (id: string, hidden: boolean) => void;
  canMarkAllRead: Accessor<boolean>;
  markAllRead: () => void;
  onSearchQueryChange: (query: string, scope: SearchScope) => void;
  searchScopes: Accessor<readonly SearchScope[]>;
  searchFailure: Accessor<string | null>;
  closeRevealedRow: () => boolean;
  resetMobileRows: () => void;
  onListActive: () => void;
  subscribeDirectoryRequest: NonNullable<MobileSessionsSheetProps["subscribeDirectoryRequest"]>;
};

const NO_DIRECTORIES = new Set<string>();

const sidebarProject = (project: ProjectEntry): SidebarProject | null => {
  const normalizedPath = normalizePath(project.path);
  if (!normalizedPath) return null;
  return {
    id: project.id,
    path: project.path,
    label: project.label,
    normalizedPath,
    icon: project.icon ?? undefined,
    color: project.color ?? undefined,
    iconImage: project.iconImage ?? undefined,
    iconBackground: project.iconBackground ?? undefined,
  };
};

const sheetProject = (project: ProjectEntry): SheetProjects[number] => ({
  id: project.id,
  path: project.path,
  label: project.label?.trim() || getProjectLabel(project.path),
  icon: project.icon ?? null,
  color: project.color ?? null,
  iconImage: project.iconImage ?? null,
  iconBackground: project.iconBackground ?? null,
});

const displayPlatform = () => (platform.os === "macos" || platform.os === "ios" ? "macos" : platform.os === "windows" ? "windows" : "other");

export function mobileSessionsData(input: MobileSessionsInput): MobileSessionsData {
  const storedProjects = select(useProjectsStore, (state) => state.projects);
  const activeProjectId = select(useProjectsStore, (state) => state.activeProjectId);
  const isSessionsLoading = select(useSessionUIStore, (state) => state.isLoading);
  const newWorktreeDialogOpen = select(useUIStore, (state) => state.isNewWorktreeDialogOpen);
  const sessionWorkEnabled = select(useUIStore, (state) => state.sessionWorkEnabled);
  const shortcutOverrides = select(useUIStore, (state) => state.shortcutOverrides);

  const search = signal("");
  const scope = signal<SearchScope>("everything");
  const scopes = useHook(() => useSearchScopes());
  const searchScope = () => effectiveSearchScope(scope(), scopes());
  const native = signal<SidebarNative | null>(input.native ?? null);
  if (!input.native) {
    let active = true;
    cleanup(() => { active = false; });
    void workspaceNative().then((value) => { if (active) native.set(value); }).catch(() => undefined);
  }

  const items = memo(() => storedProjects().flatMap((project) => sidebarProject(project) ?? []), shallow);
  const ordered = useHook(() => useProjectsInSidebarOrder(items(), true));
  const projects = memo(() => [...ordered()], shallow);
  const view = sidebarProjectView(() => projects().map(({ id }) => id));
  const actions = sidebarActions(input);
  const openDraft = (options: DraftOptions) => actions.openNewSessionDraft?.(options);

  const sidebar = sidebarCollection({
    native,
    pages: sidebarPages(() => false),
    projects,
    activeProjectId,
    homeDirectory: () => filesystemHome()?.home ?? null,
    searching: () => search().trim().length > 0,
    isVisible: () => true,
    searchText: () => search().trim(),
    searchScope,
    mobileVariant: () => true,
    view,
    onSessionSelected: input.onSelectSession,
    setActiveProjectIdOnly: (id: string) => actions.setActiveProjectIdOnly?.(id),
    setSessionSwitcherOpen: (open: boolean) => actions.setSessionSwitcherOpen?.(open),
    openNewSessionDraft: openDraft,
  });

  const searchFailure = useHook(() => useSearchFailureText(sidebar.searchStatus(), searchScopeQuery(searchScope()).searchIn === "messages"));
  const sheetProjects = memo(() => storedProjects().map(sheetProject), shallow);
  const manualOrder = select(useProjectsStore, (state) => state.manualProjectOrder);
  const manualProjects = memo(() => sortProjectsByOrder([...sheetProjects()], "manual", manualOrder()), shallow);

  const display = select(useSessionDisplayStore, (state): SheetSettings => ({
    sort: state.projectSortOrder,
    grouping: resolveSidebarGrouping(state),
    showPinned: state.showPinnedSection,
    showWork: state.showWorkSection,
    keepPinned: state.keepPinnedInPlace,
    keepWork: state.keepWorkInPlace,
  }), shallow);
  const setSettings = (patch: Partial<SheetSettings>) => {
    const store = useSessionDisplayStore.getState();
    if (patch.sort !== undefined) { store.setProjectSortOrder(patch.sort); void updateDesktopSettings({ sidebarProjectSortOrder: patch.sort }); }
    if (patch.grouping !== undefined) { store.setSidebarGrouping(patch.grouping); void updateDesktopSettings({ sidebarGrouping: patch.grouping }); }
    if (patch.showPinned !== undefined) { store.setShowPinnedSection(patch.showPinned); void updateDesktopSettings({ sidebarShowPinnedSection: patch.showPinned }); }
    if (patch.showWork !== undefined) { store.setShowWorkSection(patch.showWork); void updateDesktopSettings({ sidebarShowWorkSection: patch.showWork }); }
    if (patch.keepPinned !== undefined) { store.setKeepPinnedInPlace(patch.keepPinned); void updateDesktopSettings({ sidebarKeepPinnedInPlace: patch.keepPinned }); }
    if (patch.keepWork !== undefined) { store.setKeepWorkInPlace(patch.keepWork); void updateDesktopSettings({ sidebarKeepWorkInPlace: patch.keepWork }); }
  };
  const sections = select(useSessionDisplayStore, (state) => state.sections);
  const hiddenSections = select(useSessionDisplayStore, (state) => state.hiddenSections);
  const customSections = memo(() => sections().flatMap((entry) => entry.kind === "custom"
    ? [{ id: entry.id, name: entry.name, hidden: hiddenSections().includes(entry.id) }] : []));
  const hasChats = select(useGlobalSessionsStore, selectHasChats);
  const focused = select(useSidebarSectionsUiStore, (state) => state.focus !== null);
  const hasUnread = useHook(() => useHasUnreadSession());
  const hasBanners = useHook(() => useHasNativeSessionBanners());
  const refreshShown = () => {
    void refreshGlobalSessionsWhenShown(GLOBAL_SESSIONS_FULL_REFRESH_INTERVAL_MS).then(() => seedGlobalSessionStatusFromHost());
  };
  const connectionPhase = select(useConfigStore, (state) => state.connectionPhase);
  let previousPhase = untracked(connectionPhase);
  effect(() => {
    const phase = connectionPhase();
    const reconnected = previousPhase === "reconnecting" && phase === "connected";
    previousPhase = phase;
    if (reconnected && untracked(input.isOpen)) refreshShown();
  });
  const projectLabels = memo(() => new Map(sheetProjects().map((project) => [project.id, project.label])));
  const pinToRequest = select(useSidebarSectionsUiStore, (state) => state.pinToRequest);
  const pinListRequest = select(useSidebarSectionsUiStore, (state) => state.pinListRequest);
  const pinLists = select(useSessionDisplayStore, (state) => state.pinLists);
  const canCreatePinList = select(useSessionDisplayStore, (state) => state.pinLists.length < SIDEBAR_PIN_LISTS_MAX && canAddSidebarSection(state.sections));
  const leadRequest = select(useLeadAppearanceRequest, (state) => state.request);
  const shownLeadAvatar = select(useLeadAvatarPicks, (state) => {
    const request = leadRequest();
    const pick = request ? state.shown.get(request.session.id) : undefined;
    return pick?.isCurrent() ? pick.avatar : undefined;
  });

  const sidebarProps = memo((): SidebarProps => ({
    onSessionSelected: input.onSelectSession,
    topology: sidebar.topology(),
    view: {
      activeProjectId: activeProjectId(),
      homeDirectory: filesystemHome()?.home ?? null,
      isDesktopShellRuntime: false,
      projectSortOrder: sidebar.projectSortOrder(),
      isSessionsLoading: isSessionsLoading(),
      isWorktreeTopologyLoading: false,
      unresolvedWorktreeProjectPaths: NO_DIRECTORIES,
      projectView: view.state(),
    },
    collection: {
      model: sidebar.model(),
      scrollerActions: sidebar.scrollerActions,
      searchStatus: sidebar.searchStatus(),
      searchTotalCount: sidebar.searchTotalCount(),
    },
    actions: {
      ...actions,
      projectViewActions: view.actions,
      collapseAll: view.actions.collapseAll,
      expandAll: view.actions.expandAll,
    },
    mobilePin: {
      pinToRequest: pinToRequest(),
      pinLists: pinLists(),
      canAddSidebarSection: canCreatePinList(),
      closePinToRequest,
      requestNewPinList,
    },
    pinList: {
      pinListRequest: pinListRequest(),
      closePinListRequest,
      createPinListWithSection,
    },
    leadAppearance: {
      request: (() => {
        const request = leadRequest();
        return request ? { session: request.session, markAt: request.markAt, anchor: null, isCurrent: request.isCurrent } : null;
      })(),
      onClose: closeLeadAppearance,
      shownAvatar: shownLeadAvatar(),
      pickAvatar: pickLeadAvatar,
      isMobile: true,
    },
    worktreeDialog: {
      open: newWorktreeDialogOpen(),
      onOpenChange: (open: boolean) => useUIStore.getState().setNewWorktreeDialogOpen(open),
    },
  }));

  const settingsShortcut = memo(() => {
    const combo = getEffectiveShortcutCombo("open_settings", shortcutOverrides());
    return combo ? formatShortcutOnPlatform(combo, "Unassigned", displayPlatform()) : undefined;
  });

  return {
    projects: sheetProjects,
    sidebarProps,
    listProps: memo((): ListProps => ({ projectLabels: projectLabels(), searchRow: sidebarSearchRow })),
    sessionWorkEnabled,
    settingsShortcut,
    reorderProjects: (from, to) => useProjectsStore.getState().reorderProjects(from, to),
    openNewSessionDraft: (options) => openDraft(options),
    manualProjects,
    hasChats,
    attentionFocus: () => (focused() ? "attention" : null),
    clearAttentionFocus: clearSidebarFocus,
    settings: display,
    setSettings,
    customSections,
    setSectionHidden: setSidebarSectionHidden,
    canMarkAllRead: () => hasUnread() || hasBanners(),
    markAllRead: markAllSessionsViewed,
    onSearchQueryChange: (query, next) => {
      search.set(query);
      scope.set(next);
    },
    searchScopes: scopes,
    searchFailure,
    closeRevealedRow: () => {
      const rows = useMobileSidebarRowsStore.getState();
      if (!rows.revealedKey) return false;
      rows.setRevealed(rows.revealedKey, false);
      return true;
    },
    resetMobileRows: () => useMobileSidebarRowsStore.getState().reset(),
    onListActive: refreshShown,
    subscribeDirectoryRequest: (open) => sessionEvents.onDirectoryRequest(open),
  };
}

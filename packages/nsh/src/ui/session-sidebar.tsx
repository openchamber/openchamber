import { computed, effect, signal, Text, untracked, View } from "nsh";
import type { InputRef, JSX } from "nsh";

import type { ContentSearchStatus } from "@/hooks/useConversationSearch";
import type { ProjectEntry } from "@/lib/api/types";
import type { SearchScope } from "@/lib/search/omniQuery";

import { touchType } from "../host/touch-type";
import { t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { LeadAppearanceHost } from "./lead-appearance";
import { MobilePinToSheet } from "./mobile-pin-to-sheet";
import { NewFolderDialog } from "./new-folder-dialog";
import { NewPinListDialog } from "./new-pin-list-dialog";
import { NewWorktreeDialog } from "./new-worktree-dialog";
import { ProjectEditDialog } from "./project-edit-dialog";
import { SessionProjectCollection } from "./session-project-collection";
import { SidebarFooter, type SidebarFooterProps } from "./sidebar-footer";
import { SidebarHeader } from "./sidebar-header";
import { SidebarSearchEmptyState } from "./sidebar-search-empty-state";
import { toast } from "./toast";
import type { UpdateDialogProps } from "./update-dialog";
import { LiveUpdateDialog } from "./update-dialog/live";

type Collection = Parameters<typeof SessionProjectCollection>[0];
type Header = Parameters<typeof SidebarHeader>[0];
type Topology = Collection["topology"];
type CollectionView = Collection["view"];
type CollectionActions = Collection["actions"];
type Edit = Parameters<typeof ProjectEditDialog>[0];
type Worktree = Parameters<typeof NewWorktreeDialog>[0];
type UpdateCheck = { kind: "available" | "current" } | { kind: "error"; message: string };
type SearchInput = { current: InputRef | null };

type SearchState = {
  query: string;
  scope: SearchScope;
  apply: (query: string) => void;
  setScope: (scope: SearchScope) => void;
  reset: () => void;
  effectiveScope?: (scope: SearchScope) => SearchScope;
  scopes?: readonly SearchScope[];
};

type SidebarView = Pick<CollectionView, "activeProjectId" | "homeDirectory" | "isDesktopShellRuntime" | "projectSortOrder" | "isSessionsLoading" | "isWorktreeTopologyLoading" | "unresolvedWorktreeProjectPaths" | "projectView"> & {
  isTablet?: boolean;
  showArchivedSessions?: boolean;
};
type CollectionData = Pick<Collection, "model" | "scrollerActions"> & Partial<Pick<Collection, "searchStatus" | "searchTotalCount" | "connectVisibleCollection" | "holdProjectOrder" | "sessionFolders">>;

type SidebarActions = Pick<CollectionActions, "setActiveProjectIdOnly" | "setSessionSwitcherOpen" | "openNewSessionDraft" | "removeProject" | "reorderProjects" | "startSessionWorktreeMenuLoad" | "initialActiveSessionByProject" | "persistActiveSessionByProject" | "projectViewActions"> & {
  collapseAll: () => void;
  expandAll: () => void;
  openProjectPicker: () => void;
  openWorktreesPage: (id: string) => void;
  openSettings: () => void;
  openWorktreeDraft: (path: string, projectId?: string) => void;
  saveProject: (projectId: string, data: Parameters<Edit["onSave"]>[0]) => void;
};

export type SessionSidebarProps = {
  desktopInstanceMenuProps?: SidebarFooterProps["desktopInstanceMenuProps"];
  isVisible?: boolean;
  mobileVariant?: boolean;
  onSessionSelected?: (sessionId: string) => void;
  allowReselect?: boolean;
  hideDirectoryControls?: boolean;
  showOnlyMainWorkspace?: boolean;
  listControlsSlot?: Header["listControlsSlot"];
  phone?: {
    searchQuery: string;
    searchScope: SearchScope;
    clearSearch: () => void;
    onSearchStatusChange: (status: ContentSearchStatus) => void;
    renderList: NonNullable<CollectionView["renderList"]>;
  };
  topology?: Topology;
  view?: SidebarView;
  collection?: CollectionData;
  actions?: Partial<SidebarActions>;
  search?: SearchState;
  header?: Pick<Header, "sessionDisplay" | "sectionsManagerOpen" | "openSectionsManager" | "closeSectionsManager" | "sectionsManager" | "canAddSidebarSection" | "editSection" | "hasUnreadSession" | "markAllSessionsViewed">;
  worktreeDialog?: Omit<Worktree, "onWorktreeCreated" | "onOpenChange"> & {
    onOpenChange: (open: boolean, project?: Worktree["project"]) => void;
    render?: (props: Worktree) => JSX.Element;
  };
  update?: Omit<UpdateDialogProps, "open" | "onOpenChange"> & { available: boolean; checkForUpdates: () => Promise<UpdateCheck>; onClosed?: () => void };
  projectEdit?: Omit<Edit, "open" | "onOpenChange" | "project" | "onSave">;
  pinList?: Parameters<typeof NewPinListDialog>[0];
  folder?: Parameters<typeof NewFolderDialog>[0];
  mobilePin?: Parameters<typeof MobilePinToSheet>[0];
  leadAppearance?: Parameters<typeof LeadAppearanceHost>[0];
  registerSearchEffects?: (input: SearchInput, reset: () => void) => () => void;
  registerShortcuts?: (commands: { collapseAll: () => void; expandAll: () => void }) => () => void;
  testID?: string;
};

const IDLE_SEARCH: ContentSearchStatus = { kind: "idle" };
const ACTION = "inline-flex size-6 max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 items-center justify-center rounded-md leading-none hover:bg-interactive-hover focus-visible:ring-2 focus-visible:ring-ring";
const noop = () => undefined;

const EMPTY_TOPOLOGY = {
  projects: [], availableWorktreesByProject: new Map(), knownDirectories: new Set<string>(), isVSCode: false,
  worktreeMetadata: new Map(), gitBranches: new Map(), projectRepoStatus: new Map(), projectRootBranches: new Map(), lastRepoStatus: false,
};
const EMPTY_PROJECT_VIEW = {
  collapsedProjects: new Set<string>(),
  collapsedGroups: new Set<string>(),
  collapsedActivities: new Set<string>(),
  workExpansion: { expandedByDefault: false, toggled: new Set<string>() },
};
const NO_PROJECT_ACTIONS = { toggleGroup: noop, toggleWork: noop, toggleProject: noop, setCollapsedActivities: noop };
const NO_LAST_SELECTED = new Map<string, string>();
const NO_UNRESOLVED = new Set<string>();
const EMPTY_SCROLLER = {
  setSingleProjectId: noop,
  group: { showMoreGroupSessions: noop, resetGroupSessionLimit: noop, setActiveProjectIdOnly: noop, setSessionSwitcherOpen: noop, openNewSessionDraft: noop, onToggleCollapsedGroup: noop },
};
const EMPTY_MODEL = {
  rowModel: {
    rows: [{ kind: "empty", emptyKind: "sidebar", key: "sidebar-empty", estimateSize: 36 }],
    selectionEntries: [], selectionDescendantIds: [], rowIndexByKey: new Map([["sidebar-empty", 0]]), stickyHeaders: [], folderDropTargets: [],
    folderAuthorityByOwner: new Map(), sessionById: new Map(), folderOwnerKeyBySessionId: new Map(), selectionWorks: [],
    search: false, searchMatchCount: 0,
  },
  sectionsForRender: [], projectSections: [], singleProjectMode: false, projectRepoStatus: new Map(),
  state: {
    editingId: null, openSidebarMenuKey: null, setOpenSidebarMenuKey: noop, visibleSessionCountByGroup: new Map(),
    collapsedActivityKeys: new Set<string>(), setCollapsedActivityKeys: noop, visibleActivityCountByKey: new Map(), setVisibleActivityCountByKey: noop,
  },
  groupProps: {
    collapsedGroups: new Set<string>(), hideDirectoryControls: false, mobileVariant: false, alwaysShowActions: false, activeProjectId: null,
    expandedParents: new Set<string>(), editTitle: "", editingRowKey: null, folderRename: null,
    setFolderRenameDraft: noop, clearFolderRename: noop, setEditingId: noop, setEditingRowKey: noop, setEditTitle: noop,
    toggleParent: noop, allowReselect: false, startFolderRename: noop, startSessionWorktreeMenuLoad: () => ({ cachedTargets: [], refreshTargets: Promise.resolve([]) }),
    pinnedSessionIds: new Set<string>(), sessionOrderIndex: new Map(),
  },
} satisfies Collection["model"];
const EMPTY_SEARCH_MODEL = {
  ...EMPTY_MODEL,
  rowModel: {
    ...EMPTY_MODEL.rowModel,
    rows: [{ kind: "empty", emptyKind: "search", key: "sidebar-search-empty", estimateSize: 72 }],
    rowIndexByKey: new Map([["sidebar-search-empty", 0]]),
    search: true,
  },
} satisfies Collection["model"];

export function SessionSidebar(props: SessionSidebarProps) {
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const topology = () => props.topology ?? EMPTY_TOPOLOGY;
  const isVSCode = () => topology().isVSCode;
  const visible = () => props.isVisible !== false;
  const mobile = () => props.mobileVariant === true;
  const query = signal("");
  const selectedScope = signal<SearchScope>("everything");
  const searchMatchCount = signal<number | null>(0);
  const searchStatus = signal(IDLE_SEARCH);
  const searchInput: SearchInput = { current: null };
  const editingProjectId = signal<string | null>(null);
  const localWorktreeOpen = signal(false);
  const updateOpen = signal(false);
  const checkingUpdate = signal(false);
  const desktopQuery = () => props.search?.query ?? query();
  const desktopScope = () => props.search?.scope ?? selectedScope();
  const searchText = () => (props.phone?.searchQuery ?? desktopQuery()).trim();
  const searchScope = () => {
    const scope = props.phone?.searchScope ?? desktopScope();
    return props.search?.effectiveScope?.(scope) ?? scope;
  };
  const hasSearch = () => searchText().length > 0;
  const projects = (): readonly ProjectEntry[] => topology().projects;
  const editingProject = () => projects().find(({ id }) => id === editingProjectId()) ?? null;
  const collapseAll = () => props.actions?.collapseAll?.();
  const expandAll = () => props.actions?.expandAll?.();

  const resetSearch = () => {
    query.set("");
    selectedScope.set("everything");
    props.search?.reset();
    props.phone?.clearSearch();
  };
  const applyQuery = (text: string) => {
    if (props.search) props.search.apply(text);
    else {
      query.set(text);
      if (!text) selectedScope.set("everything");
    }
  };
  const setScope = (scope: SearchScope) => props.search ? props.search.setScope(scope) : selectedScope.set(scope);

  effect(() => !props.phone && visible() ? props.registerSearchEffects?.(searchInput, resetSearch) : undefined);
  effect(() => !isVSCode() && visible() ? props.registerShortcuts?.({ collapseAll, expandAll }) : undefined);

  const WorktreeDialog = untracked(() => props.worktreeDialog?.render) ?? NewWorktreeDialog;
  const closeSwitcher = () => {
    if (mobile()) props.actions?.setSessionSwitcherOpen?.(false);
  };
  const openSettings = () => {
    closeSwitcher();
    props.actions?.openSettings?.();
  };
  const setWorktreeOpen = (open: boolean, project?: Worktree["project"]) => {
    if (props.worktreeDialog) props.worktreeDialog.onOpenChange(open, project);
    else localWorktreeOpen.set(open);
  };
  const hasUpdate = computed(() => Boolean(props.update));
  const openUpdate = async () => {
    const update = props.update;
    if (!update || checkingUpdate()) return;
    if ((update.available && update.info) || update.idlePhase === "waiting" || update.idlePhase === "counting") {
      updateOpen.set(true);
      return;
    }
    checkingUpdate.set(true);
    try {
      const result = await update.checkForUpdates();
      if (result.kind === "error") toast.error(t("sessions.sidebar.updateCheck.errorTitle"), { description: result.message });
      if (result.kind === "current") toast.success(t("sessions.sidebar.updateCheck.latestVersion"));
      if (result.kind === "available") updateOpen.set(true);
    } finally {
      checkingUpdate.set(false);
    }
  };
  const showUpdate = () => {
    const update = props.update;
    return Boolean(update && ((update.available && (update.runtimeType === "desktop" || update.runtimeType === "web")) || update.idlePhase === "waiting" || update.idlePhase === "counting"));
  };

  const empty = () => projects().length === 0 ? (
    <View testID={part("empty-projects")} class="items-center py-6 text-center text-muted-foreground">
      <Text class="text-[13.5px] leading-[20px] font-semibold">{t("sessions.sidebar.empty.noProjects.title")}</Text>
      <Text class="mt-1 text-[12.5px] leading-[18px]">{t("sessions.sidebar.empty.noProjects.description")}</Text>
      <Button testID={part("add-project")} variant="outline" size="sm" class="mt-3" onPress={() => props.actions?.openProjectPicker?.()}>
        <Icon name="folder-add" class="size-4" />
        <Text>{t("sessions.sidebar.header.actions.addProject")}</Text>
      </Button>
    </View>
  ) : (
    <View testID={part("empty-sessions")} class="py-6 text-center text-muted-foreground">
      <Text class="text-[13.5px] leading-[20px] font-semibold">{t("sessions.sidebar.empty.noSessions.title")}</Text>
      <Text class="mt-1 text-[12.5px] leading-[18px]">{t("sessions.sidebar.empty.noSessions.description")}</Text>
    </View>
  );

  const collectionView: CollectionView = {
    get isVisible() { return visible(); },
    get hasSessionSearchQuery() { return hasSearch(); },
    get searchText() { return searchText(); },
    get searchScope() { return searchScope(); },
    get activeProjectId() { return props.view?.activeProjectId ?? null; },
    get showInlineArchived() { return isVSCode() && props.view?.showArchivedSessions === true; },
    get useGroupedSections() { return !isVSCode(); },
    get homeDirectory() { return props.view?.homeDirectory ?? null; },
    get mobileVariant() { return mobile(); },
    get hideDirectoryControls() { return props.hideDirectoryControls ?? false; },
    get showOnlyMainWorkspace() { return props.showOnlyMainWorkspace ?? false; },
    get isDesktopShellRuntime() { return props.view?.isDesktopShellRuntime ?? false; },
    get projectSortOrder() { return props.view?.projectSortOrder ?? "manual"; },
    get emptyState() { return empty(); },
    get searchEmptyState() { return <SidebarSearchEmptyState testID={part("empty-search")} />; },
    get isSessionsLoading() { return props.view?.isSessionsLoading ?? false; },
    get isWorktreeTopologyLoading() { return props.view?.isWorktreeTopologyLoading ?? false; },
    get unresolvedWorktreeProjectPaths() { return props.view?.unresolvedWorktreeProjectPaths ?? NO_UNRESOLVED; },
    get projectView() { return props.view?.projectView ?? EMPTY_PROJECT_VIEW; },
    onSearchMatchCountChange: searchMatchCount.set,
    get onSearchStatusChange() { return props.phone?.onSearchStatusChange ?? searchStatus.set; },
    get renderList() { return props.phone?.renderList; },
  };
  const collectionActions: CollectionActions = {
    get rowActions() { return { allowReselect: props.allowReselect ?? false, onSessionSelected: props.onSessionSelected }; },
    get alwaysShowActions() { return mobile() || props.view?.isTablet === true || touchType(); },
    get setActiveProjectIdOnly() { return props.actions?.setActiveProjectIdOnly ?? noop; },
    get setSessionSwitcherOpen() { return props.actions?.setSessionSwitcherOpen ?? noop; },
    get openNewSessionDraft() { return props.actions?.openNewSessionDraft ?? noop; },
    openNewWorktreeDialog: (project: { id: string; path: string }) => setWorktreeOpen(true, project),
    openWorktreesPage: (id: string) => {
      closeSwitcher();
      props.actions?.openWorktreesPage?.(id);
    },
    openProjectEditDialog: editingProjectId.set,
    get removeProject() { return props.actions?.removeProject ?? noop; },
    get reorderProjects() { return props.actions?.reorderProjects ?? noop; },
    get startSessionWorktreeMenuLoad() { return props.actions?.startSessionWorktreeMenuLoad ?? (() => ({ cachedTargets: [], refreshTargets: Promise.resolve([]) })); },
    get initialActiveSessionByProject() { return props.actions?.initialActiveSessionByProject ?? NO_LAST_SELECTED; },
    get persistActiveSessionByProject() { return props.actions?.persistActiveSessionByProject ?? noop; },
    get projectViewActions() { return props.actions?.projectViewActions ?? NO_PROJECT_ACTIONS; },
  };
  const collectionScrollerActions = computed(() => ({ ...(props.collection?.scrollerActions ?? EMPTY_SCROLLER), openProjectPicker: () => props.actions?.openProjectPicker?.() }));

  const collection = () => (
    <SessionProjectCollection
      searchStatus={props.collection?.searchStatus}
      searchTotalCount={props.collection?.searchTotalCount}
      connectVisibleCollection={props.collection?.connectVisibleCollection}
      holdProjectOrder={props.collection?.holdProjectOrder}
      sessionFolders={props.collection?.sessionFolders}
      model={props.collection?.model ?? (hasSearch() ? EMPTY_SEARCH_MODEL : EMPTY_MODEL)}
      scrollerActions={collectionScrollerActions()}
      testID={part("collection")}
      topology={topology()}
      view={collectionView}
      actions={collectionActions}
    />
  );

  const onPhone = computed(() => Boolean(props.phone));
  return () => onPhone() ? (
    <View testID={props.testID} class="min-h-0 flex-1 flex-col">
      {collection()}
      {props.pinList ? <NewPinListDialog {...props.pinList} /> : null}
      {props.mobilePin ? <MobilePinToSheet {...props.mobilePin} /> : null}
      {props.leadAppearance ? <LeadAppearanceHost {...props.leadAppearance} /> : null}
    </View>
  ) : (
    <View testID={props.testID} class="relative h-full flex-col overflow-x-hidden text-foreground">
      <SidebarHeader
        sessionDisplay={props.header?.sessionDisplay}
        sectionsManagerOpen={props.header?.sectionsManagerOpen}
        openSectionsManager={props.header?.openSectionsManager}
        closeSectionsManager={props.header?.closeSectionsManager}
        sectionsManager={props.header?.sectionsManager}
        canAddSidebarSection={props.header?.canAddSidebarSection}
        editSection={props.header?.editSection}
        hasUnreadSession={props.header?.hasUnreadSession}
        markAllSessionsViewed={props.header?.markAllSessionsViewed}
        testID={part("header")}
        hideDirectoryControls={props.hideDirectoryControls ?? false}
        showProjectDisplayControls={!isVSCode()}
        showSectionControls={!isVSCode()}
        showPagesSection={!mobile() && !isVSCode()}
        headerActionIconClass="size-4"
        headerActionButtonClass={`${ACTION} ${mobile() ? "text-muted-foreground hover:text-foreground" : "text-foreground"}`}
        listControlsSlot={props.listControlsSlot}
        closeSessionSearch={resetSearch}
        sessionSearchInputRef={searchInput}
        sessionSearchQuery={desktopQuery()}
        setSessionSearchQuery={applyQuery}
        searchScope={desktopScope()}
        setSearchScope={setScope}
        searchScopes={props.search?.scopes}
        searchStatus={hasSearch() ? searchStatus() : IDLE_SEARCH}
        searchMatchCount={hasSearch() ? searchMatchCount() : null}
        collapseAll={collapseAll}
        expandAll={expandAll}
      />
      {collection()}
      <SidebarFooter testID={part("footer")} onOpenSettings={openSettings} onOpenUpdate={() => void openUpdate()} showRuntimeButtons={!isVSCode()} showUpdateButton={showUpdate()} desktopInstanceMenuProps={props.desktopInstanceMenuProps} />
      {() => {
        const update = hasUpdate() ? untracked(() => props.update) : undefined;
        if (!update) return null;
        const state = (): UpdateDialogProps => {
          const live = props.update ?? update;
          return { ...live, open: updateOpen(), onOpenChange: (open) => { updateOpen.set(open); if (!open) live.onClosed?.(); } };
        };
        return <LiveUpdateDialog state={state} />;
      }}
      <ProjectEditDialog
        {...props.projectEdit}
        support={props.projectEdit?.support}
        open={editingProject() !== null}
        project={editingProject()}
        onOpenChange={(open: boolean) => { if (!open) editingProjectId.set(null); }}
        onSave={(data: Parameters<Edit["onSave"]>[0]) => {
          const project = editingProject();
          if (project) props.actions?.saveProject?.(project.id, data);
        }}
      />
      <WorktreeDialog
        {...props.worktreeDialog}
        project={props.worktreeDialog?.project}
        open={props.worktreeDialog?.open ?? localWorktreeOpen()}
        onOpenChange={(open: boolean) => setWorktreeOpen(open)}
        onWorktreeCreated={(path: string, project: { id: string }) => {
          closeSwitcher();
          props.actions?.openWorktreeDraft?.(path, project.id);
        }}
      />
      {props.pinList ? <NewPinListDialog {...props.pinList} /> : null}
      {props.folder ? <NewFolderDialog {...props.folder} /> : null}
      {mobile() && props.mobilePin ? <MobilePinToSheet {...props.mobilePin} /> : null}
    </View>
  );
}

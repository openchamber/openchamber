import { cleanup, Clipboard, effect, signal, untracked } from "nsh";

import { isDesktopShell } from "@/lib/desktop";
import { formatShortcutForDisplay, getEffectiveShortcutCombo } from "@/lib/shortcuts";
import { shortcutRegistry } from "@/lib/shortcuts/registry";
import { closeNewFolderRequest, useNewFolderRequest } from "@/components/session/sidebar/folders/newFolderRequest";
import { effectiveSearchScope, useSearchScopes } from "@/components/search/searchScopes";
import { closePinListRequest, createPinListWithSection, useSidebarSectionsUiStore } from "@/components/session/sidebar/sections/sectionActions";
import { useOnMachineCheckoutReveal } from "@/hooks/useMachineCheckoutNavigation";
import type { SearchScope } from "@/lib/search/omniQuery";
import { useEnterpriseMode } from "@/stores/useEnterprisePolicyStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useLeadAvatarPicks } from "@/sync/lead-avatar-picks";
import { pickLeadAvatar } from "@/sync/session-lead";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { openUrl } from "../../host/open-url";
import { currentIntlLocale, translate } from "../../lib/i18n";
import { dict } from "@/lib/i18n/messages/en";
import type { I18nKey } from "../../lib/i18n";
import { closeLeadAppearance, useLeadAppearanceRequest } from "../../ported/components/session/leadAppearanceRequest";
import { useSessionSearchEffects } from "../../ported/components/session/sidebar/shell/useSessionSearchEffects";
import { filesystemHome } from "../../sources/filesystem-home";
import { trace, tracing } from "../../testbuild/trace";
import { memo, select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { LeadAppearanceHost, type LeadAppearanceRequest } from "../../ui/lead-appearance";
import type { UpdateMessage } from "../../ui/update-dialog";
import { SessionSidebar, type SessionSidebarProps } from "../../ui/session-sidebar";
import { appUpdate } from "../app-update";
import { HostSwitcher, resolveCurrentHost } from "../connection/host-switcher";
import { checkRemoteServerUpdate } from "../connection/remote-server-update";
import { WorktreeCreator } from "../projects/lazy-dialogs";
import { projectSettingsSupport } from "../projects/project-settings-support";
import { sidebarActions } from "./actions";
import type { DraftOptions } from "./actions";
import { registerSidebarDisplayShortcuts } from "./display-shortcuts";
import { sidebarCollection } from "./collection";
import { sidebarHeader } from "./header";
import { workspaceNative, type SidebarNative } from "./native-source";
import { sidebarPages } from "./pages";
import { sidebarProjectView } from "./project-view";
import { sidebarProjects } from "./projects";
import { subscribeSidebarSessionSearch } from "./search-request";

export type { SidebarNative } from "./native-source";

export type SidebarScreenProps = {
  isVisible?: boolean;
  isRevealed?: () => boolean;
  mobileVariant?: boolean;
  onSelectSession?: (sessionId: string) => void;
  onNewSession?: (options: DraftOptions) => void;
  onProjectChange?: (projectId: string, path: string) => void;
  onAddProject?: () => void;
  native?: SidebarNative;
  listControlsSlot?: SessionSidebarProps["listControlsSlot"];
  testID?: string;
};

const isMessage = (key: string): key is I18nKey => Object.hasOwn(dict, key);
const updateText: UpdateMessage = (key, values) => isMessage(key) ? translate(key, values) : key;

const NO_DIRECTORIES = new Set<string>();

export function SidebarScreen(props: SidebarScreenProps) {
  const storedProjects = select(useProjectsStore, (state) => state.projects);
  const activeProjectId = select(useProjectsStore, (state) => state.activeProjectId);
  const isSessionsLoading = select(useSessionUIStore, (state) => state.isLoading);
  const newWorktreeDialogOpen = select(useUIStore, (state) => state.isNewWorktreeDialogOpen);
  const newWorktreeProject = select(useUIStore, (state) => state.newWorktreeDialogProject);
  const enterpriseMode = useHook(() => useEnterpriseMode());
  const newFolderRequest = select(useNewFolderRequest, (state) => state.request);

  const source = untracked(() => props.native) ?? workspaceNative();
  const native = () => source;

  const { registered, all: projects } = sidebarProjects();
  const query = signal("");
  const scope = signal<SearchScope>("everything");
  const scopes = useHook(() => useSearchScopes());
  const effectiveScope = (value: SearchScope) => effectiveSearchScope(value, scopes());
  const resetSearch = () => {
    query.set("");
    scope.set("everything");
  };
  useHook(() => useOnMachineCheckoutReveal(resetSearch));
  const searchValue = () => untracked(query);
  const view = sidebarProjectView(projects);
  const actions = sidebarActions(props);
  cleanup(shortcutRegistry.register("collapse_sessions_all", () => view.actions.collapseAll()));
  cleanup(shortcutRegistry.register("expand_sessions_all", () => view.actions.expandAll()));
  cleanup(registerSidebarDisplayShortcuts(() => untracked(() => props.isVisible !== false && props.isRevealed?.() !== false)));
  const showPages = () => props.mobileVariant !== true;
  const pages = sidebarPages(showPages);
  const openDraft = (options: DraftOptions) => actions.openNewSessionDraft?.(options);
  const pinListRequest = select(useSidebarSectionsUiStore, (state) => state.pinListRequest);
  const leadRequest = select(useLeadAppearanceRequest, (state) => state.request);
  const leadAppearance = memo((): LeadAppearanceRequest | null => {
    const request = leadRequest();
    return request ? { session: request.session, markAt: request.markAt, anchor: null, isCurrent: request.isCurrent } : null;
  });
  const shownLeadAvatar = select(useLeadAvatarPicks, (state) => {
    const request = leadAppearance();
    const pick = request ? state.shown.get(request.session.id) : undefined;
    return pick?.isCurrent() ? pick.avatar : undefined;
  });

  if (tracing("sidebar")) {
    effect(() => trace("sidebar", "store-projects", { stored: storedProjects().map((project) => project.path), registered: registered().length, listed: projects().length, active: activeProjectId() }));
  }

  const sidebar = sidebarCollection({
    native,
    projects,
    activeProjectId,
    homeDirectory: () => filesystemHome()?.home ?? null,
    searching: () => query().trim().length > 0,
    isVisible: () => props.isVisible !== false,
    searchText: () => query().trim(),
    searchScope: () => effectiveScope(scope()),
    mobileVariant: () => props.mobileVariant === true,
    pages,
    view,
    onSessionSelected: props.onSelectSession,
    setActiveProjectIdOnly: (id: string) => actions.setActiveProjectIdOnly?.(id),
    setSessionSwitcherOpen: (open: boolean) => actions.setSessionSwitcherOpen?.(open),
    openNewSessionDraft: openDraft,
  });
  const app = appUpdate();
  const header = sidebarHeader({ pages, projects, registeredProjects: registered, showPages, draftMatchCount: sidebar.draftMatchCount });
  const shortcuts = select(useUIStore, (state) => state.shortcutOverrides);
  const instanceMenu: NonNullable<SessionSidebarProps["desktopInstanceMenuProps"]> = {
    testID: props.testID ? `${props.testID}-servers` : undefined,
    isDesktopShell: isDesktopShell(),
    HostSwitcher,
    resolveCurrentInstance: resolveCurrentHost,
    checkRemoteUpdate: checkRemoteServerUpdate,
    updateMessage: updateText,
    get toggleShortcutLabel() { return formatShortcutForDisplay(getEffectiveShortcutCombo("toggle_services_menu", shortcuts())); },
  };
  const sidebarView = {
    get activeProjectId() { return activeProjectId(); },
    get homeDirectory() { return filesystemHome()?.home ?? null; },
    isDesktopShellRuntime: isDesktopShell(),
    get projectSortOrder() { return sidebar.projectSortOrder(); },
    get isSessionsLoading() { return isSessionsLoading(); },
    isWorktreeTopologyLoading: false,
    unresolvedWorktreeProjectPaths: NO_DIRECTORIES,
    get projectView() { return view.state(); },
  };
  const collection: NonNullable<SessionSidebarProps["collection"]> = {
    get model() { return sidebar.model(); },
    scrollerActions: sidebar.scrollerActions,
    holdProjectOrder: sidebar.holdProjectOrder,
    sessionFolders: sidebar.sessionFolders,
    get searchStatus() { return sidebar.searchStatus(); },
    get searchTotalCount() { return sidebar.searchTotalCount(); },
  };

  return (
    <>
      <SessionSidebar
        testID={props.testID}
        isVisible={props.isVisible}
        mobileVariant={props.mobileVariant}
        onSessionSelected={props.onSelectSession}
        listControlsSlot={props.listControlsSlot}
        header={header()}
        desktopInstanceMenuProps={instanceMenu}
        update={{
          ...app.dialog(),
          available: app.store().available,
          info: app.store().info,
          error: app.store().error || app.dialog().webError,
          t: updateText,
          locale: currentIntlLocale(),
          checkForUpdates: app.check,
          onOpenExternal: (url) => void openUrl(url),
          onCopyCommand: async (command) => await Clipboard.writeText(command) !== "failed",
        }}
        topology={sidebar.topology()}
        view={sidebarView}
        collection={collection}
        search={{
          query: query(),
          scope: scope(),
          apply: (text: string) => {
            query.set(text);
            if (!text) scope.set("everything");
          },
          setScope: scope.set,
          reset: resetSearch,
          effectiveScope,
          scopes: scopes(),
        }}
        registerSearchEffects={(input) => {
          useHook(() => useSessionSearchEffects({ sessionSearchInputRef: input, getSessionSearchValue: searchValue, subscribeSearchRequest: subscribeSidebarSessionSearch }));
          return () => undefined;
        }}
        actions={{
          ...actions,
          projectViewActions: view.actions,
          collapseAll: view.actions.collapseAll,
          expandAll: view.actions.expandAll,
        }}
        folder={{ request: newFolderRequest(), closeNewFolderRequest }}
        worktreeDialog={{
          open: newWorktreeDialogOpen(),
          project: newWorktreeProject() ?? undefined,
          onOpenChange: (open, project) => useUIStore.getState().setNewWorktreeDialogOpen(open, project),
          render: (dialog) => <WorktreeCreator {...dialog} />,
        }}
        projectEdit={{ support: projectSettingsSupport(enterpriseMode()) }}
        pinList={{
          pinListRequest: pinListRequest(),
          closePinListRequest,
          createPinListWithSection,
        }}
      />
      <LeadAppearanceHost
        request={leadAppearance()}
        onClose={closeLeadAppearance}
        shownAvatar={shownLeadAvatar()}
        pickAvatar={pickLeadAvatar}
        isMobile={props.mobileVariant === true}
      />
    </>
  );
}

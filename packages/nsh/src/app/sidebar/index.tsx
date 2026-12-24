import { cleanup, Clipboard, effect, openUrl, signal, untracked } from "nsh";

import { closeNewFolderRequest, useNewFolderRequest } from "@/components/session/sidebar/folders/newFolderRequest";
import { effectiveSearchScope, useSearchScopes } from "@/components/search/searchScopes";
import { closePinListRequest, createPinListWithSection, useSidebarSectionsUiStore } from "@/components/session/sidebar/sections/sectionActions";
import type { ProjectEntry } from "@/lib/api/types";
import { normalizePath } from "@/lib/pathNormalization";
import type { SearchScope } from "@/lib/search/omniQuery";
import { useEnterpriseMode } from "@/stores/useEnterprisePolicyStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useLeadAvatarPicks } from "@/sync/lead-avatar-picks";
import { pickLeadAvatar } from "@/sync/session-lead";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { currentIntlLocale, translate } from "../../lib/i18n";
import { dict } from "@/lib/i18n/messages/en";
import type { I18nKey } from "../../lib/i18n";
import { closeLeadAppearance, useLeadAppearanceRequest } from "../../ported/components/session/leadAppearanceRequest";
import { useProjectsInSidebarOrder } from "../../ported/components/session/sidebar/list/useProjectsInSidebarOrder";
import { useSessionSearchEffects } from "../../ported/components/session/sidebar/shell/useSessionSearchEffects";
import { filesystemHome } from "../../sources/filesystem-home";
import { trace, tracing } from "../../testbuild/trace";
import { memo, select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { shallow } from "../../state/zustand-shallow";
import { LeadAppearanceHost, type LeadAppearanceRequest } from "../../ui/lead-appearance";
import type { UpdateMessage } from "../../ui/update-dialog";
import { SessionSidebar, type SessionSidebarProps } from "../../ui/session-sidebar";
import { appUpdate } from "../app-update";
import { WorktreeCreator } from "../projects/lazy-dialogs";
import { projectSettingsSupport } from "../projects/project-settings-support";
import { sidebarActions } from "./actions";
import type { DraftOptions } from "./actions";
import { sidebarCollection, type SidebarProject } from "./collection";
import { sidebarHeader } from "./header";
import { workspaceNative, type SidebarNative } from "./native-source";
import { sidebarPages } from "./pages";
import { sidebarProjectView } from "./project-view";
import { subscribeSidebarSessionSearch } from "./search-request";

export type { SidebarNative } from "./native-source";

export type SidebarScreenProps = {
  isVisible?: boolean;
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
const NO_DIRECTORIES = new Set<string>();

export function SidebarScreen(props: SidebarScreenProps) {
  const storedProjects = select(useProjectsStore, (state) => state.projects);
  const activeProjectId = select(useProjectsStore, (state) => state.activeProjectId);
  const isSessionsLoading = select(useSessionUIStore, (state) => state.isLoading);
  const newWorktreeDialogOpen = select(useUIStore, (state) => state.isNewWorktreeDialogOpen);
  const newWorktreeProject = select(useUIStore, (state) => state.newWorktreeDialogProject);
  const enterpriseMode = useHook(() => useEnterpriseMode());
  const newFolderRequest = select(useNewFolderRequest, (state) => state.request);

  const native = signal<SidebarNative | null>(props.native ?? null);
  if (!props.native) {
    let active = true;
    cleanup(() => { active = false; });
    void workspaceNative().then((value) => { if (active) native.set(value); }).catch(() => undefined);
  }

  const items = memo(() => storedProjects().flatMap((project) => sidebarProject(project) ?? []), shallow);
  const ordered = useHook(() => useProjectsInSidebarOrder(items(), true));
  const projects = memo(() => [...ordered()], shallow);
  const query = signal("");
  const scope = signal<SearchScope>("everything");
  const scopes = useHook(() => useSearchScopes());
  const effectiveScope = (value: SearchScope) => effectiveSearchScope(value, scopes());
  const searchValue = () => untracked(query);
  const view = sidebarProjectView(() => projects().map(({ id }) => id));
  const actions = sidebarActions(props);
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
    effect(() => trace("sidebar", "store-projects", { stored: storedProjects().map((project) => project.path), items: items().length, ordered: ordered().length, active: activeProjectId() }));
    effect(() => trace("sidebar", "native-source", { ready: native() !== null }));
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
  const header = sidebarHeader({ pages, projects, showPages, draftMatchCount: sidebar.draftMatchCount });
  const sidebarView = {
    get activeProjectId() { return activeProjectId(); },
    get homeDirectory() { return filesystemHome()?.home ?? null; },
    isDesktopShellRuntime: false,
    get projectSortOrder() { return sidebar.projectSortOrder(); },
    get isSessionsLoading() { return isSessionsLoading(); },
    isWorktreeTopologyLoading: false,
    unresolvedWorktreeProjectPaths: NO_DIRECTORIES,
    get projectView() { return view.state(); },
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
        collection={{
          model: sidebar.model(),
          scrollerActions: sidebar.scrollerActions,
          sessionFolders: sidebar.sessionFolders,
          searchStatus: sidebar.searchStatus(),
          searchTotalCount: sidebar.searchTotalCount(),
        }}
        search={{
          query: query(),
          scope: scope(),
          apply: (text: string) => {
            query.set(text);
            if (!text) scope.set("everything");
          },
          setScope: scope.set,
          reset: () => {
            query.set("");
            scope.set("everything");
          },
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

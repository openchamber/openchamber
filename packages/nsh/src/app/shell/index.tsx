import { cleanup, computed, effect, signal, untracked, View, windowSize } from "nsh";
import type { JSX, Point, ViewRef } from "nsh";

import { collectSessionSubtreeIds, undoArchive } from "@/components/session/sidebar/sessions/sessionSubtreeActions";
import type { ProjectActionRun } from "@/components/layout/useProjectActionsRunner";
import { watchZoneFit, type SidebarFoldReason } from "@/components/layout/zoneFitWatch";
import { failureOfError, spaceFailureText } from "@/components/session/spaces/spaceFailureText";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { useGuestSurfaces, useGuestTabsInScope } from "@/hooks/useGuestSurfaces";
import { canUseElectronDesktopIPC, invokeDesktop } from "@/lib/desktop";
import { useDeviceInfo } from "@/lib/device";
import { useGuestBadgeStore } from "@/lib/guests/badge-store";
import { useI18n } from "@/lib/i18n/useI18n";
import { pluginModeFromId } from "@/lib/surfaces/modes";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { normalizeProjectActionDirectory } from "@/lib/projectActions";
import { resolveSessionProject } from "@/lib/sessionProjectResolution";
import { useGuestsStore } from "@/lib/guests/store";
import { useMultiRunTitle } from "@/lib/multirun/useMultiRuns";
import { spaceProjectDirectoryIn, useSpacesJourneyRead, useSpacesStore } from "@/lib/spaces/spaces-store";
import { selectWorkflowsSurfaceAvailable } from "@/lib/workflows/availability";
import { formatShortcutForDisplay } from "@/lib/shortcuts/bindings";
import { UNASSIGNED_SHORTCUT } from "@/lib/shortcuts/combo";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import { getEffectiveShortcutPrefix } from "@/lib/shortcuts/schema";
import type { ShortcutActionId } from "@/lib/shortcuts/schema";
import { isZoneShown, railDockOf } from "@/lib/workspace/zones";
import type { ContextZone } from "@/lib/workspace/zones";
import { useEffectiveDirectory } from "@/hooks/useEffectiveDirectory";
import { usePaletteShortcuts } from "@/hooks/usePaletteShortcuts";
import { useDraftRemoteTarget } from "@/lib/locations/useDraftRemoteTarget";
import { countWaitingReceivedPages, useReceivedPagesStore } from "@/components/chat/sharePages/received/receivedPagesStore";
import { useSharedPagesSurfaceShown } from "@/components/chat/sharePages/sharedPagesShown";
import { useSubagentsSurfaceShown } from "@/components/chat/subagents/panel";
import { useRepositoryHostProvider } from "@/components/references/referenceSources";
import { useSourceControlProvider, useSourceControlProviders } from "@/lib/source-control/providers/registry";
import { useDirectoryStore as useAppDirectoryStore } from "@/stores/useDirectoryStore";
import { useGitStore } from "@/stores/useGitStore";
import { hasConnectedSourceControlAccount, useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useTerminalStore } from "@/stores/useTerminalStore";
import { isChatCoveredByPage, normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { useSessionWorktreeStore } from "@/sync/session-worktree-store";
import { useIsSessionAiRenamePending } from "@/sync/use-session-ai-rename";

import { registerCloseTab } from "../../host/close-tab-place";
import { contextPanelWindow, contextPanelWindowAvailable, createContextPanelWindow } from "../../host/context-panel-window";
import { createWebContextWindow } from "../../host/web-context-window";
import { chatPinEpoch, noteChatWidth } from "../../ui/motion/chat-pin";
import { Toaster } from "../../ui/sonner";
import { ToasterScope } from "../../ui/toaster-scope";
import { moveKnowledgeDeleteToasts } from "../../ui/pending-knowledge-deletes";
import { ShortcutBridge } from "../../host/shortcut-bridge";
import { currentTitleBar, titleBarChrome, windowControlsSide, windowDragEnabled } from "../../host/title-bar";
import { setChatCovered } from "../../ported/components/layout/rightSlot";
import { nativeSidebarLists } from "../../ported/components/session/sidebar/nativeSidebarLists";
import { browserPreviewAvailable } from "../../lib/browser/preview-availability";
import { t } from "../../lib/i18n";
import { memo, select, snapshot, track } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { AccountConsentHost } from "./account-consent-host";
import { closeUnavailableBrowserTabs } from "./unavailable-browser-tabs";
import { closeUnavailablePullPanel } from "./unavailable-pull-panel";
import { closeGuestPage, openGuestPage } from "../guests/guest-page";
import { PluginPane } from "../../ui/plugin-pane";
import { syncGuestScope } from "./guest-scope";
import { currentLead } from "../lead/lead-view";
import { workStatusContextUsage } from "../chat/work-status-card";
import { readPopupContextUsage } from "./popup-context-usage";
import { WorkStatusColumn } from "./work-status-column";
import { chatAreaWidth } from "../chat/work-status-placement";
import { MainCollisionBoundary } from "../../ui/dropdown-menu/main-collision-boundary";
import { areaHeldByMenu } from "../../ui/dropdown-menu/menu-held-area";
import { ChatFrame } from "../../ui/chat-frame";
import { ContextPanelRail, type ContextPanelRailProps } from "../../ui/context-panel-rail";
import { ContextWindowFrame } from "../../ui/context-window-frame";
import { DetachedPanelRail } from "../../ui/detached-panel-rail";
import { ErrorBoundary } from "../../ui/error-boundary/error-boundary";
import { KeepAliveVisible } from "../../ui/keep-alive/keep-alive";
import { SharedTrustConfirmHost } from "../../ui/shared-trust-confirm-dialog";
import { EngineLayer, WhenStarted } from "../../web/page/start/engine-part";
import { Header } from "../../ui/header";
import { rem } from "../../ui/root-size";
import { createSidebarPeek } from "./sidebar-peek";
import { Sidebar, sidebarOpenWidth } from "../../ui/sidebar";
import { SidebarTopBar } from "../../ui/sidebar-top-bar";
import { TitlebarLeftControls } from "../../ui/titlebar-left-controls";
import { createZoneDragSurface, ZoneDragContext } from "../../ui/zone-drag";
import { ZoneDropOverlay } from "../../ui/zone-drop-overlay";
import {
  activeProject,
  activeSurface,
  chatContext,
  hasLocationMark,
  normalizeDirectory,
  openDirectory,
  sameBadge,
  sameLabel,
  sameProject,
  sameSurface,
  nativeSessionLabel,
  sessionLabel,
  worktreeBadge,
  worktreeBranch,
} from "./shell-state";
import { CommentsProvider } from "../comments/CommentsProvider";
import { createKeptPanes, KeptPanesContext, KeptPanesOwner } from "../context-panel/kept-panes";
import { lazyScreen } from "../lazy-screen";
import { loadSurface } from "../load-surface";
import { followOpenRequests } from "../open-requests";
import { GlobalShortcuts } from "./global-shortcuts";
import { NumberShortcuts } from "./number-shortcuts";
import { useProjectActionsRunner } from "./project-actions";
import { shellProjectActions } from "./project-actions-runner";
import { useRailChangedFiles } from "./rail-changed-files";
import type { ProjectActionScope } from "./project-actions";
import { sessionMenuPlacements } from "./session-menu-placement";
import { MachineWorkHost } from "./machine-work-host";
import { SessionDialogsHost } from "./session-dialogs-host";

const closePages = () => useUIStore.getState().closeMainSurfaces();
const ArchivePage = lazyScreen(() => import("../archive/archive-page").then((module) => module.ArchivePage), closePages);
const IntegrationsCatalogView = lazyScreen(() => import("../../ui/integrations-catalog-view").then((module) => module.IntegrationsCatalogView), closePages);
const OverviewHost = lazyScreen(() => import("./overview").then((module) => module.OverviewHost), closePages);
const ProjectActionsDialog = lazyScreen(() => import("../../ui/project-actions-dialog").then((module) => module.ProjectActionsDialog), () => useUIStore.getState().setProjectActionsDialogOpen(false));
const ScheduledTasksPage = lazyScreen(() => import("../scheduled-tasks/scheduled-tasks-page").then((module) => module.ScheduledTasksPage), closePages);
const SourceBoardHost = lazyScreen(() => import("./source-board").then((module) => module.SourceBoardHost), closePages, (props) => props.open);
const SpacesView = lazyScreen(() => import("../../ui/spaces-view").then((module) => module.SpacesView), closePages);
const UsageStatsView = lazyScreen(() => import("../../ui/usage-stats-view").then((module) => module.UsageStatsView), closePages);
const WorktreesPage = lazyScreen(async () => {
  const [{ WorktreesView }, { ProjectWorktreesSection }] = await Promise.all([import("../../ui/worktrees-view"), import("../worktrees/project-worktrees-section")]);
  return () => <WorktreesView renderSection={(project) => <ProjectWorktreesSection project={project} />} />;
}, closePages);

type SidebarFold = { current: SidebarFoldReason | null };

export type SidebarListControlsSlot = { show: (controls: JSX.Element | null) => void };

export type AppShellProps = {
  chromeReady?: () => boolean;
  sidebar?: JSX.Element;
  renderSidebar?: (slot: { listControlsSlot: SidebarListControlsSlot; isRevealed: () => boolean }) => JSX.Element;
  center: JSX.Element;
  contextPanel?: JSX.Element;
  onOpenAppMenu?: (point: Point) => void;
  renderContextPanel?: (availableSize: () => number | undefined) => JSX.Element;
  restoreContextPanelOwner?: () => void;
  contextPanels?: (props: { zone: ContextZone; availableSize?: number; variant?: "center" | "side"; detached?: boolean; onDetach?: () => void }) => JSX.Element;
  testID?: string;
};

type UiTranslate = ReturnType<typeof useI18n>["t"];

const part = (id: string | undefined, name: string) => (id ? `${id}-${name}` : undefined);

async function archiveSessionTree(id: string, uiT: UiTranslate): Promise<{ ok: boolean; undo?: () => void }> {
  const ids = [id, ...collectSessionSubtreeIds(id, [], false)];
  const reopenId = useSessionUIStore.getState().currentSessionId === id ? id : null;
  const { archivedIds, failedIds } = await useSessionUIStore.getState().archiveSessions(ids);
  if (failedIds.length > 0) return { ok: false };
  const runtimeKey = getRuntimeKey();
  return { ok: true, undo: () => void undoArchive(archivedIds, reopenId, runtimeKey, uiT) };
}

async function deleteSessionTree(id: string): Promise<{ ok: boolean }> {
  const ids = [id, ...collectSessionSubtreeIds(id, [], true)];
  const { failedIds } = await useSessionUIStore.getState().deleteSessions(ids);
  return { ok: failedIds.length === 0 };
}

function SpacesPage() {
  const spaces = useHook(() => {
    const { t: uiT } = useI18n();
    const { journey, error } = useSpacesJourneyRead();
    return { journey, errorReason: error ? spaceFailureText(uiT, failureOfError(error)) : null };
  });
  return <SpacesView journey={spaces().journey} errorReason={spaces().errorReason} />;
}

const CONTEXT_WINDOW_TOASTER = "context-window";

function ContextWindowToaster() {
  cleanup(() => moveKnowledgeDeleteToasts(CONTEXT_WINDOW_TOASTER, undefined));
  return <EngineLayer><Toaster id={CONTEXT_WINDOW_TOASTER} /></EngineLayer>;
}

export function AppShell(props: AppShellProps) {
  const contextAreaWidth = signal<number | undefined>(undefined);
  const contextAreaHeight = signal<number | undefined>(undefined);
  const listControls = signal<JSX.Element | null>(null);
  const listControlsSlot: SidebarListControlsSlot = { show: (controls) => listControls.set(controls) };
  const isSidebarOpen = select(useUIStore, (state) => state.isSidebarOpen);
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const sessionTabsEnabled = select(useUIStore, (state) => state.sessionTabsEnabled);
  const workVisible = select(useUIStore, (state) => state.workStatusPanelVisible);
  const workEnabled = select(useUIStore, (state) => state.workStatusPanelEnabled);
  const workFits = select(useUIStore, (state) => state.workStatusPanelFits);
  const workOverlayOpen = select(useUIStore, (state) => state.workStatusOverlayOpen);
  const contextSurfaceZones = select(useUIStore, (state) => state.contextSurfaceZones);
  const railOrder = select(useUIStore, (state) => state.contextRailOrder);
  const hiddenSurfaces = select(useUIStore, (state) => state.contextRailHiddenSurfaces);

  const currentSessionId = select(useSessionUIStore, (state) => state.currentSessionId);
  const isDraftOpen = select(useSessionUIStore, (state) => Boolean(state.newSessionDraft?.open));
  const attachment = memo(() => {
    const id = currentSessionId();
    return id ? track(useSessionWorktreeStore).getAttachment(id) : undefined;
  });
  const labelForSession = (id: string | null) => sessionLabel(track(useGlobalSessionsStore), id)
    ?? nativeSessionLabel(nativeSidebarLists().sessions, id);
  const currentSession = memo(() => labelForSession(currentSessionId()), sameLabel);
  const project = select(useProjectsStore, activeProject, sameProject);
  const sessionDirectory = () => currentSession()?.directory ?? null;
  const hooked = useHook(() => ({
    runTitle: useMultiRunTitle(useUIStore((state) => state.runOverviewKey)),
    draftSpace: useDraftRemoteTarget(),
    homeDirectory: useAppDirectoryStore((state) => state.homeDirectory),
    effectiveDirectory: useEffectiveDirectory(),
    projectActionsMobile: useDeviceInfo().isMobile,
  }));
  const aiRenaming = useHook(() => {
    const id = useSessionUIStore((state) => state.currentSessionId);
    const sessionDir = useGlobalSessionsStore((state) => sessionLabel(state, id)?.directory ?? null);
    return useIsSessionAiRenamePending(id ?? "", normalizeDirectory(sessionDir));
  });
  const directory = memo(() => openDirectory(track(useSessionUIStore), sessionDirectory(), hooked().draftSpace));
  const gitBranch = memo(() => {
    const open = directory();
    return open ? track(useGitStore).directories.get(open)?.status?.current?.trim() ?? null : null;
  });
  const branch = memo(() => worktreeBranch(track(useSessionUIStore), sessionDirectory(), gitBranch()));
  const isChatContext = memo(() => chatContext(track(useSessionUIStore), sessionDirectory(), hooked().homeDirectory));
  const projectActionContext = memo(() => {
    if (isChatContext()) return null;
    const open = openDirectory(track(useSessionUIStore), sessionDirectory(), null);
    const { projects, activeProjectId } = track(useProjectsStore);
    const parent = spaceProjectDirectoryIn(track(useSpacesStore), open);
    const owner = resolveSessionProject(projects, track(useSessionUIStore).availableWorktreesByProject, open, parent)
      ?? projects.find((entry) => entry.id === activeProjectId);
    return owner ? { projectRef: { id: owner.id, path: owner.path }, directory: open || owner.path } : null;
  });
  const actionScope = memo<ProjectActionScope | null>(() => {
    const context = projectActionContext();
    const space = hooked().draftSpace;
    if (!context || hooked().projectActionsMobile || space?.kind === "preparing") return null;
    const directory = normalizeProjectActionDirectory(space?.kind === "ready" ? space.directory : context.directory);
    if (!directory) return null;
    return {
      project: context.projectRef, directory,
      projectDirectory: normalizeProjectActionDirectory(context.projectRef.path), runtime: getRuntimeKey(),
    };
  }, (a, b) => a === b || Boolean(a && b && a.project.id === b.project.id && a.project.path === b.project.path
    && a.directory === b.directory && a.runtime === b.runtime));
  const actionRunner = useProjectActionsRunner(actionScope, () => hooked().effectiveDirectory);
  effect(() => shellProjectActions.set(actionRunner()));
  cleanup(() => shellProjectActions.set(null));
  const projectActionsDialogOpen = select(useUIStore, (state) => state.isProjectActionsDialogOpen);
  const actionTab = (state: ReturnType<typeof useTerminalStore.getState>, run: ProjectActionRun) =>
    state.getDirectoryState(run.directory)?.tabs.find((tab) => tab.id === run.tabId);
  const actionPreviewUrl = select(useTerminalStore, (state) => {
    const runner = actionRunner();
    const run = runner?.shown ? runner.runOf(runner.shown) : null;
    return run ? actionTab(state, run)?.previewUrl ?? null : null;
  });
  const actionAgentBadges = memo(() => {
    const runner = actionRunner();
    if (!runner) return {};
    const state = track(useTerminalStore);
    const badges: Record<string, boolean> = {};
    for (const action of runner.actions) {
      const run = runner.runOf(action);
      const purpose = run ? actionTab(state, run)?.purpose : null;
      if (purpose?.type === "project-action" && purpose.agentSessionId) badges[action.id] = true;
    }
    return badges;
  });
  const badge = memo(() => worktreeBadge(attachment(), {
    pending: t("gitView.empty.worktreeSetupInProgress"),
    missing: t("sessions.sidebar.group.worktreeMissing"),
  }), sameBadge);

  const directoryKey = memo(() => {
    const effective = hooked().effectiveDirectory;
    return effective ? normalizeContextPanelDirectoryKey(effective) : "";
  });
  const panelState = memo(() => {
    const key = directoryKey();
    return key ? track(useUIStore).contextPanelByDirectory[key] : undefined;
  });
  const changedFilesCount = getRegisteredRuntimeAPIs() ? useHook(() => useRailChangedFiles()) : () => 0;
  const sourceControlConnected = useHook(() => {
    const key = directoryKey();
    return useSourceControlAuthStore((state) => hasConnectedSourceControlAccount(state.entries, key || undefined));
  });
  closeUnavailablePullPanel(directoryKey);
  closeUnavailableBrowserTabs(directoryKey);
  const trackerDescriptor = useHook(() => {
    const providers = useSourceControlProviders();
    const repositoryProvider = useRepositoryHostProvider(directoryKey() || null);
    const descriptor = useSourceControlProvider(repositoryProvider === "none" ? null : repositoryProvider ?? providers[0]?.id);
    return repositoryProvider === "none" ? null : descriptor;
  });
  const receivedPagesShown = useHook(() => useSharedPagesSurfaceShown());
  const waitingPagesCount = select(useReceivedPagesStore, countWaitingReceivedPages);
  const subagentsShown = useHook(() => useSubagentsSurfaceShown());
  const lead = currentLead();
  const guestBadges = select(useGuestBadgeStore, (state) => state.countByGuest);
  const workflowsAvailable = select(useUIStore, selectWorkflowsSurfaceAvailable);
  const switcher = loadSurface(() => props.chromeReady?.() !== false, () => import("../session-switcher"));
  const switcherSources = computed(() => switcher()?.headerSessionSwitcherSources());
  const sessionMenuPlacement = sessionMenuPlacements();
  const railAtBottom = () => railDockOf(contextSurfaceZones() ?? {}) === "bottom";
  const webPanel = props.contextPanels ? createWebContextWindow(() => hooked().effectiveDirectory) : null;
  followOpenRequests(() => hooked().effectiveDirectory ?? null, { panelPage: Boolean(webPanel?.parent) });
  const popupContextUsage = webPanel?.parent ? readPopupContextUsage() : null;
  const detached = () => Boolean(webPanel?.detached() || (props.contextPanels && contextPanelWindow()));
  const sidebarFold: SidebarFold = { current: null };
  effect(() => {
    const key = directoryKey();
    if (!key || detached()) return;
    return untracked(() => watchZoneFit({ directoryKey: key, folded: sidebarFold, readRowWidth: () => untracked(contextAreaWidth) }));
  });
  const railProps = {
    get directoryKey() { return directoryKey(); },
    get contextSurfaceZones() { return contextSurfaceZones(); },
    get panelState() { return panelState(); },
    get railOrder() { return railOrder(); },
    get hiddenSurfaces() { return hiddenSurfaces(); },
    browserOffered: browserPreviewAvailable,
    get changedFilesCount() { return changedFilesCount(); },
    get sourceControlConnected() { return sourceControlConnected(); },
    get trackerDescriptor() { return trackerDescriptor(); },
    get receivedPagesShown() { return receivedPagesShown(); },
    get waitingPagesCount() { return waitingPagesCount(); },
    get subagentsShown() { return subagentsShown(); },
    get lead() { return lead(); },
    get workflowsShown() { return workflowsAvailable() && Boolean(hooked().effectiveDirectory); },
    get guestSurfaces() { return guestSurfaces(); },
    get guestBadges() { return guestBadges(); },
    surfaceShortcut: (orderNumber) => surfaceShortcut(orderNumber),
    get terminalShortcut() { return shortcutLabel("toggle_terminal", ""); },
    get contextUsage() {
      if (popupContextUsage) return popupContextUsage();
      const usage = workStatusContextUsage();
      return usage?.reading ? { contextReading: usage.reading, totalCost: usage.totalCost } : undefined;
    },
    onReorder: (order) => snapshot(useUIStore).setContextRailOrder(order),
    onOpenSurface: (key, mode) => snapshot(useUIStore).openContextSurface(key, mode),
    onClearGuestBadge: (pluginId) => snapshot(useGuestBadgeStore).clearBadge(pluginId),
  } satisfies ContextPanelRailProps;
  const renderPanelWindow = (returnToOwner: () => void) => {
    const windowPanes = createKeptPanes();
    const rail: ContextPanelRailProps = Object.defineProperties(
      { testID: "context-window-rail", onReturnToOwner: returnToOwner },
      Object.getOwnPropertyDescriptors(railProps),
    );
    return (
      <ToasterScope.Provider value={CONTEXT_WINDOW_TOASTER}>
      <KeptPanesContext.Provider value={windowPanes}>
        <View class="flex-1 text-[16px] leading-[1.5] antialiased">
          <ContextWindowFrame
            testID="context-window"
            effectiveDirectory={hooked().effectiveDirectory ?? ""}
            rail={rail}
            paneOwner={<CommentsProvider><KeptPanesOwner panes={windowPanes} /></CommentsProvider>}
            renderPanel={(zone, variant) => (
              <CommentsProvider>{props.contextPanels?.({ zone, variant }) ?? null}</CommentsProvider>
            )}
          />
          <ContextWindowToaster />
        </View>
      </KeptPanesContext.Provider>
      </ToasterScope.Provider>
    );
  };
  const panelWindow = webPanel ?? (props.contextPanels && contextPanelWindowAvailable
    ? createContextPanelWindow(renderPanelWindow, props.restoreContextPanelOwner)
    : null);
  const detachPanel = () => !isMobile() && !detached() && (!webPanel || webPanel.available()) ? panelWindow?.open : undefined;

  const shortcutOverrides = select(useUIStore, (state) => state.shortcutOverrides);
  const shortcutLabel = (action: ShortcutActionId, unassigned?: string) =>
    formatShortcutForDisplay(getEffectiveShortcutCombo(action, shortcutOverrides()), unassigned);
  const surfaceShortcut = (orderNumber: number) => {
    const prefix = getEffectiveShortcutPrefix("switch_context_surface", shortcutOverrides());
    return prefix && prefix !== UNASSIGNED_SHORTCUT ? formatShortcutForDisplay(`${prefix}+${orderNumber === 10 ? "0" : orderNumber}`) : undefined;
  };
  const titlebarControlsWidth = signal<number | undefined>(undefined);
  const headerHeight = signal<number | undefined>(undefined);
  const uiT = useHook(() => useI18n().t);
  useHook(() => usePaletteShortcuts());
  syncGuestScope();
  const guestSurfaces = useHook(() => useGuestSurfaces());

  const covered = select(useUIStore, isChatCoveredByPage);
  const surface = memo(() => activeSurface(track(useUIStore), track(useGuestsStore).guests, track(useProjectsStore).projects, hooked().runTitle), sameSurface);
  const runOpen = select(useUIStore, (state) => state.runOverviewKey !== null);
  const runSurface = loadSurface(runOpen, () => import("../multirun/MultirunScreen"), closePages);
  const scheduledOpen = select(useUIStore, (state) => state.isScheduledTasksDialogOpen);
  const archiveOpen = select(useUIStore, (state) => state.isArchivePageOpen);
  const overviewOpen = select(useUIStore, (state) => state.isOverviewOpen);
  const worktreesOpen = select(useUIStore, (state) => state.worktreesPageProjectId !== null);
  const usageOpen = select(useUIStore, (state) => state.isUsageStatsPageOpen);
  const catalogOpen = select(useUIStore, (state) => state.isIntegrationsCatalogOpen);
  const sourceBoardOpen = select(useUIStore, (state) => state.isSourceBoardOpen);
  const sourceBoardOpened = signal(false);
  effect(() => {
    if (sourceBoardOpen()) sourceBoardOpened.set(true);
  });
  const guestPage = openGuestPage();
  const guestPageIds = memo(() => { const page = guestPage(); return page ? [page.id] : []; });
  const spacesOpen = select(useUIStore, (state) => state.isolatedSpacesEnabled && state.spacesPageProjectId !== null);
  const settingsOpen = select(useUIStore, (state) => state.isSettingsDialogOpen);
  const chatActive = () => !covered() && !settingsOpen();
  const closeSurfaces = () => snapshot(useUIStore).closeMainSurfaces();
  const openMiniChat = () => {
    const sessionId = currentSessionId();
    if (sessionId) void invokeDesktop("desktop_open_session_mini_chat_window", { sessionId, directory: directory() ?? "" });
  };
  effect(() => {
    const active = covered();
    untracked(() => setChatCovered(active));
  });
  cleanup(() => setChatCovered(false));
  effect(() => {
    if (covered()) return registerCloseTab(closeSurfaces, 1);
  });
  effect(() => useSessionUIStore.subscribe((state, prev) => {
    const sessionSelected = Boolean(state.currentSessionId) && state.currentSessionId !== prev.currentSessionId;
    const draftOpened = Boolean(state.newSessionDraft?.open) && state.newSessionDraft !== prev.newSessionDraft;
    if (sessionSelected || draftOpened) closeSurfaces();
  }));

  const chatAreaMeasured = signal(false);
  const publishChatArea = ({ bounds }: { bounds: { size: { width: number } } }) => {
    chatAreaMeasured.set(true);
    chatAreaWidth.set(bounds.size.width);
  };
  const zoneDrag = createZoneDragSurface({ centre: false });
  const mainView = signal<ViewRef | null>(null);
  const center = () => (
    <View testID={part(props.testID, "main")} ref={mainView.set} role="region" class="relative min-h-0 min-w-0 flex-1 overflow-hidden"
      onLayout={({ bounds }) => noteChatWidth(bounds.size.width)}>
      {() => {
        chatPinEpoch();
        return <View class="absolute size-0" accessibilityElementsHidden />;
      }}
      <MainCollisionBoundary.Provider value={mainView}>
        <View class="absolute inset-0" style={{ visibility: covered() ? "hidden" : "visible" }} accessibilityElementsHidden={covered()}>
          <KeepAliveVisible.Provider value={chatActive}>
            <ErrorBoundary>{props.center}</ErrorBoundary>
          </KeepAliveVisible.Provider>
        </View>
        {() => {
          const MultirunScreen = runSurface()?.MultirunScreen;
          return runOpen() && MultirunScreen
            ? <ErrorBoundary><MultirunScreen testID={part(props.testID, "run")} /></ErrorBoundary>
            : null;
        }}
        {scheduledOpen() ? <ErrorBoundary><ScheduledTasksPage /></ErrorBoundary> : null}
        {archiveOpen() ? <ErrorBoundary><ArchivePage testID={part(props.testID, "archive")} /></ErrorBoundary> : null}
        {catalogOpen() ? <ErrorBoundary><IntegrationsCatalogView directory={hooked().effectiveDirectory ?? null} /></ErrorBoundary> : null}
        {usageOpen() ? (
          <View testID={part(props.testID, "usage")} class="absolute inset-0 z-10 bg-background">
            <ErrorBoundary><UsageStatsView /></ErrorBoundary>
          </View>
        ) : null}
        {sourceBoardOpened() ? <ErrorBoundary><SourceBoardHost open={sourceBoardOpen()} /></ErrorBoundary> : null}
        {overviewOpen() ? <ErrorBoundary><OverviewHost /></ErrorBoundary> : null}
        {worktreesOpen() ? <ErrorBoundary><WorktreesPage /></ErrorBoundary> : null}
        {spacesOpen() ? <ErrorBoundary><SpacesPage /></ErrorBoundary> : null}
        <Each of={guestPageIds()} key={(id) => id}>
          {(id) => (
            <View testID={part(props.testID, "guest")} class="absolute inset-0 z-10 bg-background">
              <ErrorBoundary><PluginPane mode={pluginModeFromId(id())} surface="page" item={null} onDismiss={() => closeGuestPage(id())} /></ErrorBoundary>
            </View>
          )}
        </Each>
      </MainCollisionBoundary.Provider>
    </View>
  );

  const scopedPanel = useHook(() => useGuestTabsInScope(panelState()));
  const savedSidebarWidth = select(useUIStore, (state) => state.sidebarWidth);
  const expectedChatWidth = computed(() => {
    if (isMobile() || (!detached() && isZoneShown(scopedPanel(), contextSurfaceZones(), "left"))) return null;
    const sidebar = (props.renderSidebar || props.sidebar) && isSidebarOpen() ? sidebarOpenWidth(savedSidebarWidth()) : 0;
    return windowSize().width - sidebar - (railAtBottom() ? 0 : rem(2.5));
  });
  chatAreaWidth.set(untracked(expectedChatWidth));
  effect(() => {
    if (!chatAreaMeasured()) chatAreaWidth.set(expectedChatWidth());
  });
  const besideFrame = () => (Boolean(props.renderSidebar || props.sidebar) && isSidebarOpen() && !isMobile())
    || (!detached() && isZoneShown(scopedPanel(), contextSurfaceZones(), "left"));
  const chatFrame = () => (
    <ChatFrame testID={part(props.testID, "chat-frame")} class="flex-row" flushStart={besideFrame()} bottomGap={!props.contextPanels} covered={covered()}>
      {center()}
      <WorkStatusColumn testID={part(props.testID, "status-column")} />
    </ChatFrame>
  );

  const sidebarPeek = createSidebarPeek({ headerHeight: () => headerHeight() ?? currentTitleBar().height });
  const sidebarRevealed = () => isSidebarOpen() || sidebarPeek.peek().state !== false;
  if (webPanel?.parent) {
    return <View class="flex-1 bg-background">{webPanel.ready() ? renderPanelWindow(webPanel.bringBack) : null}</View>;
  }
  const panes = createKeptPanes();
  return (
    <ZoneDragContext.Provider value={zoneDrag}>
    <KeptPanesContext.Provider value={panes}>
    <WhenStarted><KeptPanesOwner panes={panes} /></WhenStarted>
    <View
      testID={props.testID}
      class="relative h-full flex-row bg-background"
      onMouseMove={sidebarPeek.onMouseMove()}
      onMouseLeave={sidebarPeek.onMouseLeave()}
    >
      {isMobile() ? null : <ShortcutBridge />}
      {isMobile() ? null : <GlobalShortcuts />}
      <WhenStarted>
      {isMobile() ? null : <NumberShortcuts rail={railProps} />}
      {projectActionsDialogOpen() ? <ProjectActionsDialog runner={actionRunner()} runStartedByAgentByActionId={actionAgentBadges()} /> : null}
      <SharedTrustConfirmHost />
      <ErrorBoundary><AccountConsentHost testID={part(props.testID, "account-consent")} /></ErrorBoundary>
      <ErrorBoundary><MachineWorkHost testID={part(props.testID, "machine-work")} /></ErrorBoundary>
      <ErrorBoundary><SessionDialogsHost testID={part(props.testID, "session-dialogs")} /></ErrorBoundary>
      </WhenStarted>
      <TitlebarLeftControls
        testID={part(props.testID, "titlebar")}
        toggleSidebarShortcut={shortcutLabel("toggle_sidebar")}
        newSessionShortcut={shortcutLabel("new_chat", "")}
        onWidthChange={titlebarControlsWidth.set}
        height={currentTitleBar().height}
        startInset={currentTitleBar().startInset}
        windowControls={{ usesFramelessChrome: titleBarChrome() === "frameless", side: windowControlsSide() }}
        onOpenAppMenu={props.onOpenAppMenu}
      />
      <View testID={part(props.testID, "frame")} class="min-w-0 flex-1 flex-row overflow-hidden bg-oc-shell">
        {props.renderSidebar || props.sidebar ? (
          <Sidebar
            testID={part(props.testID, "sidebar")}
            isOpen={isSidebarOpen()}
            isMobile={isMobile()}
            peek={sidebarPeek.peek()}
            paneFocus={sidebarPeek.sidebarFocus}
            headerHeight={headerHeight() ?? currentTitleBar().height}
            class="border-border"
            topBar={props.renderSidebar ? <SidebarTopBar actionsSlotRef={() => undefined} titlebarStartInset={currentTitleBar().startInset} dragEnabled={windowDragEnabled()} titlebarControlsWidth={titlebarControlsWidth()} headerHeight={headerHeight() ?? currentTitleBar().height}>{listControls()}</SidebarTopBar> : undefined}
          >
            {/* Keep the reveal accessor as the slot value: Sidebar can read the slot untracked. */}
            {() => props.renderSidebar ? props.renderSidebar({ listControlsSlot, isRevealed: sidebarRevealed }) : props.sidebar}
          </Sidebar>
        ) : null}
        <WhenStarted>
        <View class="relative min-w-0 flex-1 flex-col" onTouchStartCapture={sidebarPeek.pressOutside}>
          <Header
            testID={part(props.testID, "header")}
            titlebar={{ ...currentTitleBar(), controlsWidth: titlebarControlsWidth(), drag: windowDragEnabled() }}
            onHeaderHeight={(height) => { if (height > 0) headerHeight.set(height); }}
            sidebarOpen={isSidebarOpen()}
            isMobile={isMobile()}
            isVSCode={false}
            sessionTabsEnabled={sessionTabsEnabled()}
            currentSessionId={currentSessionId()}
            currentSession={currentSession()}
            sessionById={labelForSession}
            listedSessionById={(id) => nativeSidebarLists().sessions.find((session) => session.id === id)}
            isNewSessionDraftOpen={isDraftOpen()}
            isCurrentSessionAiRenaming={aiRenaming()}
            activeProject={project()}
            openDirectory={directory()}
            branch={branch()}
            worktreeBadge={badge()}
            isChatContext={isChatContext()}
            hasLocationMark={hasLocationMark(directory())}
            workStatus={{ visible: workVisible(), enabled: workEnabled(), fits: workFits(), overlayOpen: workOverlayOpen() }}
            setWorkStatusEnabled={(enabled) => snapshot(useUIStore).setWorkStatusPanelEnabled(enabled)}
            setWorkStatusOverlayOpen={(open) => snapshot(useUIStore).setWorkStatusOverlayOpen(open)}
            registryShortcuts
            renameSession={(id, title) => snapshot(useSessionUIStore).updateSessionTitle(id, title)}
            archiveSessionTree={(id) => archiveSessionTree(id, uiT())}
            deleteSessionTree={deleteSessionTree}
            sessionSwitcherSources={switcherSources()?.()}
            sessionListShortcutLabel={shortcutLabel("open_session_list", "")}
            activeSurface={surface()}
            closeSurface={closeSurfaces}
            sessionMenuPlacement={sessionMenuPlacement}
            contextReading={workStatusContextUsage()?.reading ?? undefined}
            contextDirectory={hooked().effectiveDirectory ?? null}
            contextTotalCost={workStatusContextUsage()?.totalCost ?? null}
            openMiniChat={currentSessionId() && !isDraftOpen() && canUseElectronDesktopIPC() ? openMiniChat : undefined}
            projectActionsContext={projectActionContext()}
            projectActionsRunner={actionRunner()}
            projectActionPreviewUrl={actionPreviewUrl()}
            projectActionAgentBadges={actionAgentBadges()}
            allProjectActionsShortcut={shortcutLabel("open_project_actions", "")}
          />
          <View testID={part(props.testID, "workspace")} class={`relative min-h-0 flex-1 ${railAtBottom() ? "flex-col" : "flex-row"} ${areaHeldByMenu() ? "pointer-events-none" : ""}`}>
            <View
              ref={zoneDrag.setRow}
              testID={part(props.testID, "row")}
              class="relative min-h-0 min-w-0 flex-1 flex-row"
              onLayout={({ bounds }) => {
                contextAreaHeight.set(Math.round(bounds.size.height) || undefined);
                const width = Math.round(bounds.size.width);
                contextAreaWidth.set(width || undefined);
              }}
            >
              {props.contextPanels ? (
                <>
                  {props.contextPanels({ zone: "left", get availableSize() { return contextAreaWidth(); }, get detached() { return detached(); }, get onDetach() { return detachPanel(); } })}
                  <View testID={part(props.testID, "chat-area")} class="min-h-0 min-w-0 flex-1 flex-row" onLayout={publishChatArea}>
                    <View ref={zoneDrag.setChat} class="min-h-0 min-w-0 flex-1 flex-col">
                      {chatFrame()}
                      {props.contextPanels({ zone: "bottom", get availableSize() { return contextAreaHeight(); }, get detached() { return detached(); }, get onDetach() { return detachPanel(); } })}
                    </View>
                    {props.contextPanels({ zone: "right", get availableSize() { return contextAreaWidth(); }, get detached() { return detached(); }, get onDetach() { return detachPanel(); } })}
                  </View>
                </>
              ) : (
                <View testID={part(props.testID, "chat-area")} class="min-h-0 min-w-0 flex-1 flex-row" onLayout={publishChatArea}>
                  {chatFrame()}{props.renderContextPanel ? props.renderContextPanel(contextAreaWidth) : props.contextPanel ?? null}
                </View>
              )}
            </View>
            {props.chromeReady?.() === false ? (
              directoryKey() ? <View testID={part(props.testID, "rail-space")} class={`shrink-0 ${railAtBottom() ? "h-11 w-full" : "h-full w-10"}`} /> : null
            ) : detached() && panelWindow ? (
              <DetachedPanelRail
                testID={part(props.testID, "detached-rail")}
                horizontal={railAtBottom()}
                showContextPanelWindow={panelWindow.show}
                bringContextPanelBack={panelWindow.bringBack}
              />
            ) : directoryKey() ? (
              <ContextPanelRail
                {...railProps}
                testID={part(props.testID, "rail")}
                detachAvailable={Boolean(detachPanel())}
                onDetach={detachPanel()}
              />
            ) : null}
          </View>
        </View>
        </WhenStarted>
      </View>
      <ZoneDropOverlay testID={part(props.testID, "zone-drop")} drag={zoneDrag.overlay.drag} hovered={zoneDrag.overlay.hovered} pointer={zoneDrag.overlay.pointer} />
    </View>
    </KeptPanesContext.Provider>
    </ZoneDragContext.Provider>
  );
}

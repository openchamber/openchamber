import { cleanup, effect, platform, safeArea, signal, Text, untracked, View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import { openPagesWhileOffline } from "@/apps/deepLinkNavigation";
import { subscribeMobilePlanRequests } from "@/apps/mobilePlanRequests";
import type { MobilePlan } from "@/apps/mobilePlanRequests";
import type { MobileChangesCommitRequest } from "@/apps/mobileChangesCommitRequest";
import { countWaitingReceivedPages, useReceivedPagesStore } from "@/components/chat/sharePages/received/receivedPagesStore";
import { useSharedPagesSurfaceShown } from "@/components/chat/sharePages/sharedPagesShown";
import { connectMobileSettingsNavigation, MOBILE_SETTINGS_PAGES } from "@/apps/mobileSettingsNavigation";
import type { MobileSettingsStage } from "@/apps/mobileSettingsNavigation";
import { useOnMachineCheckoutReveal } from "@/hooks/useMachineCheckoutNavigation";
import type { MobileChangesInitialDiff } from "@/hooks/useMobileChangesNavigation";
import { closeAllBackLayers } from "@/lib/mobileBackLayers";
import { connectMobileWorkspaceOpener, shownMobileWorkspaceTabs } from "@/lib/mobileWorkspaceTabs";
import type { MobileWorkspaceTab } from "@/lib/mobileWorkspaceTabs";
import { useGuestBadgeStore } from "@/lib/guests/badge-store";
import { guardGuestPageLeave, runAfterGuestPageLeave } from "@/lib/guests/page-dirty";
import { openSession } from "@/lib/router/openSessionFromRoute";
import type { DraftSpaceTarget } from "@/lib/spaces/space-creation-requests";
import { isPluginContextPanelMode, pluginModeFromId } from "@/lib/surfaces/modes";
import { useUIStore } from "@/stores/useUIStore";
import { useUpdateStore } from "@/stores/useUpdateStore";
import { selectWorkflowsSurfaceAvailable } from "@/lib/workflows/availability";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { leaveField } from "../../host/focus";
import { direction, translate } from "../../lib/i18n";
import type { I18nKey } from "../../lib/i18n";
import { followBrowserBack } from "../../mobile/browser-back";
import { bindParentSessionBack } from "../../mobile/native-chrome";
import { memo, select, snapshot } from "../../state/bind";
import { ScrollableOverlay } from "../../ui/scrollable-overlay";
import { useHook } from "../../state/hooks/use-hook";
import { ArchiveHost } from "../archive/archive-page";
import { ErrorBoundary } from "../../ui/error-boundary/error-boundary";
import { MobileAppScope } from "../../ui/mobile-app-scope";
import type { MobileAppActions } from "../../ui/mobile-app-scope";
import { GuestActionHosts } from "../../ui/guest-hosts";
import { MobileFullscreenSurface } from "../../ui/mobile-fullscreen-surface";
import { MobileSessionsSheet } from "../../ui/mobile-sessions-sheet";
import { MobileWorkspaceDrawer } from "../../ui/mobile-workspace-drawer";
import type { MobileWorkspaceDrawerProps } from "../../ui/mobile-workspace-drawer";
import type { MobileFilesAPI, MobileFilesSurfaceProps } from "../../ui/mobile-files-surface";
import { NodePlanView } from "../../ui/node-plan-view";
import { planSendHost } from "../../ui/plan-send";
import { PluginPane } from "../../ui/plugin-pane";
import { SavedPlanView } from "../../ui/saved-plan-view";
import { holdKnowledgeRecordings, useKnowledgeOwner } from "../context-panel/surfaces";
import { LiveScheduledTasksView } from "../scheduled-tasks/scheduled-tasks-page";
import { ProjectPicker, WorktreeCreator } from "../projects/lazy-dialogs";
import { MobileProjectEditHost } from "../projects/mobile-project-edit-host";
import { SourceBoardHost } from "../shell/source-board";
import { UsageStatsView } from "../../ui/usage-stats-view";
import { ThemeBackdrop } from "../../ui/theme-backdrop";
import { MultirunScreen } from "../multirun/MultirunScreen";
import { closeGuestPage, openGuestPage } from "../guests/guest-page";
import { SettingsApp } from "../settings";
import type { SettingsPageRegistry } from "../settings/registry";
import { ReceivedPageSurface, sharedPagesListProps } from "../surfaces/received";
import { WorkflowsSurface } from "../surfaces/workflows";
import { LeadSurface } from "../lead/lead-panel";
import { leadKey } from "../lead/lead-view";
import { syncGuestScope } from "../shell/guest-scope";
import { OverviewHost } from "../shell/overview";
import type { DraftOptions } from "../sidebar/actions";
import type { SidebarNative } from "../sidebar/native-source";
import { edgeSwipe } from "./edge-swipe";
import { FrameBrowserPane } from "../browser/frame-pane";
import { followFileRequests } from "./file-requests";
import { phoneGuestFileActions, phoneGuestPages, phoneGuestTabs } from "./guest-tabs";
import { PageRoot } from "../../web/page/page-root";
import { MobileDeleteWorktreeHost } from "./delete-worktree";
import { MobileShellHeader } from "./header";
import { RUN_MODULES } from "./run-modules";
import { mobileSessionsData } from "./sessions-sheet";
import { MobileWorkspaceStatus } from "./workspace-status";

type Surface = "archive" | "board" | "overview" | "scheduled" | "settings" | "update" | "usage";
type Received = { receivedId: string; title: string };
type ChangeRequest = { diff: MobileChangesInitialDiff } | { commit: MobileChangesCommitRequest };
type ChangesOptions = Parameters<MobileAppActions["openChanges"]>[0];

export type MobileShellCenterInput = {
  registerParentSessionBack: (handler: (() => void) | null) => void;
};

export type MobileShellViewProps = {
  center: (input: MobileShellCenterInput) => JSX.Element;
  sessionId: string | null;
  directory: string | null;
  workspaceFiles?: MobileFilesAPI;
  workspaceDirectory?: string | null;
  workspaceDraftSpace?: DraftSpaceTarget | null;
  renderWorkspaceChanges?: MobileWorkspaceDrawerProps["renderChanges"];
  renderWorkspaceTerminal?: MobileWorkspaceDrawerProps["renderTerminal"];
  renderWorkspaceEditor?: MobileFilesSurfaceProps["renderEditor"];
  liveSessionTitle?: string | null;
  onDrawerVisibilityChange?: (visible: boolean) => void;
  onSelectSession: (sessionId: string) => void;
  onNewSession?: (options: DraftOptions) => void;
  onProjectChange?: (projectId: string, path: string) => void;
  settingsPages?: SettingsPageRegistry;
  renderUpdate?: () => JSX.Element;
  native?: SidebarNative;
  testID?: string;
};

const SURFACES = {
  archive: "sessions.archivePage.title", board: "sourceBoard.title", overview: "overview.title", scheduled: "sessions.scheduledTasks.dialog.title", settings: "mobile.menu.settings", update: "mobile.menu.update", usage: "usageStats.title",
} satisfies Record<Surface, I18nKey>;

export function MobileShellView(props: MobileShellViewProps) {
  const sessionsOpen = signal(false);
  let sessionsButton: ViewRef | null = null;
  const workspaceOpen = signal(false);
  const workspaceShown = signal(false);
  effect(() => { props.onDrawerVisibilityChange?.(sessionsOpen() || workspaceOpen() || workspaceShown()); });
  const active = signal<Surface | null>(null);
  const settingsStage = signal<MobileSettingsStage>("nav");
  const plan = signal<MobilePlan | null>(null);
  const received = signal<Received | null>(null);
  const changes = signal<ChangeRequest | null>(null);
  const order = select(useUIStore, (state) => state.mobileWorkspaceTabOrder);
  const hidden = select(useUIStore, (state) => state.mobileWorkspaceHiddenTabs);
  const runOverview = select(useUIStore, (state) => state.runOverviewKey);
  const overviewAvailable = select(useUIStore, (state) => state.overviewFeatureAvailable);
  // React's MobileWorkspaceDrawer: the Workflows tab shows once workflows exist for a directory.
  const workflowsAvailable = select(useUIStore, selectWorkflowsSurfaceAvailable);
  const receivedPagesShown = useHook(() => useSharedPagesSurfaceShown());
  const waitingPagesCount = select(useReceivedPagesStore, countWaitingReceivedPages);
  const pagesProps = sharedPagesListProps();
  syncGuestScope();
  const guestTabs = phoneGuestTabs();
  const guestPages = phoneGuestPages();
  const guestFileActions = phoneGuestFileActions();
  const guestPage = openGuestPage();
  const guestPageIds = memo(() => { const page = guestPage(); return page ? [page.id] : []; });
  const leaveGuestPage = () => snapshot(useUIStore).setOpenGuestPage(null);
  const extensionTabs = memo(() => guestTabs().map((guest) => guest.mode));
  const tabs = () => shownMobileWorkspaceTabs(order(), hidden(), extensionTabs());
  const tab = signal<MobileWorkspaceTab>(tabs()[0] ?? "status");
  const workspaceDirectory = () => (props.workspaceDirectory === undefined ? props.directory : props.workspaceDirectory);
  const leadOwner = leadKey(() => props.sessionId);
  const lead = memo(() => Boolean(leadOwner() && workspaceDirectory()));
  effect(() => {
    if (!lead() && tab() === "lead") tab.set(tabs()[0] ?? "status");
  });
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  let previewBack: (() => boolean) | null = null;
  let settingsBack: (() => boolean) | null = null;
  let parentBack: (() => void) | null = null;
  let mounted = true;
  cleanup(() => { mounted = false; });

  const sessions = mobileSessionsData({
    native: props.native,
    isOpen: () => sessionsOpen(),
    onSelectSession: (sessionId) => {
      sessionsOpen.set(false);
      props.onSelectSession(sessionId);
    },
    onNewSession: (options) => {
      sessionsOpen.set(false);
      props.onNewSession?.(options);
    },
    onProjectChange: props.onProjectChange,
  });

  const closeSurface = () => { leaveField(); active.set(null); plan.set(null); };
  const openSettings = (stage: MobileSettingsStage) => { settingsStage.set(stage); active.set("settings"); };
  const openWorkspace = () => {
    const current = tab();
    if (!tabs().some((entry) => entry === current) && current !== "workflows" && !(current === "pages" && receivedPagesShown()) && !(current === "lead" && lead())) tab.set(tabs()[0] ?? "status");
    workspaceOpen.set(true);
  };
  const openFiles = () => { changes.set(null); tab.set("files"); workspaceOpen.set(true); };
  const openChanges = (options: ChangesOptions = {}) => {
    const { diffPath, staged, ...location } = options;
    changes.set(diffPath ? { diff: { ...location, path: diffPath, staged: staged === true } } : null);
    tab.set("changes");
    workspaceOpen.set(true);
  };
  const showChat = () => {
    received.set(null);
    closeSurface();
    leaveGuestPage();
    workspaceOpen.set(false);
    sessionsOpen.set(false);
    snapshot(useUIStore).setRunOverviewKey(null);
  };
  const actions: MobileAppActions = {
    showChat, openChanges, openFiles, openSourceBoard: () => active.set("board"), openPlan: plan.set, openReceivedPage: received.set,
  };
  const leave = () => { closeSurface(); sessionsOpen.set(false); };
  const openSessionsFromEdge = () => sessionsOpen.set(true);
  const swipe = edgeSwipe({
    onLeftEdgeSwipe: () => (direction() === "rtl" ? openWorkspace() : openSessionsFromEdge()),
    onRightEdgeSwipe: () => (direction() === "rtl" ? openSessionsFromEdge() : openWorkspace()),
    enabled: () => !sessionsOpen() && !workspaceOpen() && active() === null,
  });

  const layerBack = (): boolean => {
    if (received()) { received.set(null); return true; }
    if (plan()) { plan.set(null); return true; }
    if (active() === "settings") {
      leaveField();
      if (settingsBack?.()) return true;
    }
    if (active()) { closeSurface(); return true; }
    if (guestPage()) { leaveGuestPage(); return true; }
    if (workspaceOpen()) {
      if (tab() === "preview" && previewBack?.()) return true;
      workspaceOpen.set(false);
      return true;
    }
    if (sessionsOpen()) { sessionsOpen.set(false); return true; }
    return false;
  };
  bindParentSessionBack({ onBack: layerBack, overviewOpen: () => runOverview() !== null, returnToParent: () => parentBack });
  followBrowserBack(sessionsOpen, layerBack);

  effect(() => connectMobileWorkspaceOpener((request, revalidate) => runAfterGuestPageLeave(() => {
    if (!mounted) return false;
    leaveGuestPage();
    if (request.tab === "changes" && request.commit) changes.set({ commit: { scope: "commit", directory: request.commit.directory } });
    tab.set(request.tab);
    workspaceOpen.set(true);
    return true;
  }, revalidate)));
  effect(() => { if (runOverview()) sessionsOpen.set(false); });
  effect(() => {
    const current = tab();
    if (isPluginContextPanelMode(current) && !extensionTabs().includes(current)) tab.set(untracked(tabs)[0] ?? "status");
  });
  effect(() => useSessionUIStore.subscribe((state, previous) => {
    if (state.currentSessionId && state.currentSessionId !== previous.currentSessionId) snapshot(useUIStore).setRunOverviewKey(null);
  }));
  effect(() => openPagesWhileOffline(() => guardGuestPageLeave(() => {
    if (!mounted) return;
    closeAllBackLayers();
    received.set(null);
    closeSurface();
    leaveGuestPage();
    tab.set("pages");
    workspaceOpen.set(true);
  })));
  followFileRequests({ openFiles, showChat: leave });
  effect(() => subscribeMobilePlanRequests(plan.set));
  effect(() => connectMobileSettingsNavigation(MOBILE_SETTINGS_PAGES, openSettings));
  useHook(() => useOnMachineCheckoutReveal(() => { closeSurface(); sessionsOpen.set(true); }));
  effect(() => { snapshot(useUIStore).setIsMobile(true); });

  const updateOffered = select(useUpdateStore, (state) => state.available && (state.runtimeType === "desktop" || state.runtimeType === "web"));
  const footer = () => ({
    instanceLabel: null,
    onOpenSettings: () => openSettings("nav"),
    onOpenUsage: () => active.set("usage"),
    onOpenScheduled: () => active.set("scheduled"),
    onOpenArchive: () => active.set("archive"),
    onOpenOverview: overviewAvailable() ? () => active.set("overview") : undefined,
    onOpenSourceBoard: actions.openSourceBoard,
    onOpenUpdate: updateOffered() ? () => active.set("update") : undefined,
  });

  const surface = (name: Surface) => {
    switch (name) {
      case "usage": return <UsageStatsView />;
      case "scheduled": return <LiveScheduledTasksView layout="mobile" onLeave={(reason) => { leave(); if (reason === "file") openFiles(); }} />;
      case "board": return <SourceBoardHost open mobile={{
        onLeave: leave,
        onClose: closeSurface,
        openChanges: () => openChanges(),
      }} />;
      case "settings": return <SettingsApp pages={props.settingsPages} testID={id("settings")} mobile={{
        initialMobileStage: settingsStage(), registerBackHandler: (handler) => { settingsBack = handler; },
        visiblePageSlugs: [...MOBILE_SETTINGS_PAGES], onClose: closeSurface,
      }} />;
      case "overview": return <OverviewHost mobile={{ onLeave: leave }} />;
      case "update": return <ScrollableOverlay outerClass="h-full" contentClass="px-5 py-4" disableHorizontal>{props.renderUpdate?.()}</ScrollableOverlay>;
      case "archive": return <ArchiveHost testID={id("archive")} layout="mobile" onLeave={leave} />;
    }
  };
  const openSurface = () => {
    const name = active();
    if (!name || (name === "overview" && !overviewAvailable())) return null;
    const title = translate(SURFACES[name]);
    const headerless = name === "board" || name === "settings";
    return <MobileFullscreenSurface testID={id(`surface-${name}`)} open onBrowserBack={layerBack} variant="fullscreen" dialogAlign="app" onClose={closeSurface}
      ariaLabel={title} title={headerless ? undefined : name === "usage" ? (
        <Text role="header" accessibilityLevel={2} class="truncate text-[16px] leading-[23px] font-medium text-foreground">{title}</Text>
      ) : title} headerless={headerless}>
      <ErrorBoundary>{surface(name)}</ErrorBoundary>
    </MobileFullscreenSurface>;
  };
  const selectedPlan = (value: MobilePlan) => <MobileFullscreenSurface open onBrowserBack={layerBack} variant="fullscreen" onClose={() => plan.set(null)} ariaLabel={value.title} title={value.title}>
    <ErrorBoundary>{value.nodePlan ? <NodePlanView plan={value.nodePlan} /> : <SavedPlanView savedProjectPlan={{ projectRef: value.projectRef, planId: value.id }} {...planSendHost(value.projectRef, value.id)}
      onClose={() => plan.set(null)} onNavigatedToChat={() => { closeSurface(); workspaceOpen.set(false); }} />}</ErrorBoundary>
  </MobileFullscreenSurface>;
  const selectedPage = (value: Received) => <MobileFullscreenSurface open onBrowserBack={layerBack} variant="fullscreen" onClose={() => received.set(null)} ariaLabel={value.title} title={value.title}>
    <ErrorBoundary><ReceivedPageSurface directory={workspaceDirectory()} receivedId={value.receivedId} onAddedToChat={() => { received.set(null); workspaceOpen.set(false); }} /></ErrorBoundary>
  </MobileFullscreenSurface>;

  const guestPageTitle = () => { const page = guestPage(); return page ? page.pageTitle ?? page.name : ""; };
  const selectedGuestPage = (guestId: string) => <MobileFullscreenSurface testID={id("guest-page")} open onBrowserBack={layerBack} variant="fullscreen" dialogAlign="app" onClose={leaveGuestPage}
    ariaLabel={guestPageTitle()} title={guestPageTitle()} disableEscapeDismiss>
    <ErrorBoundary><PluginPane testID={id("guest-page-frame")} mode={pluginModeFromId(guestId)} surface="page" item={null} onDismiss={() => closeGuestPage(guestId)} /></ErrorBoundary>
  </MobileFullscreenSurface>;

  const knowledge = useKnowledgeOwner();
  holdKnowledgeRecordings(workspaceOpen, knowledge);
  const drawer = () => {
    const request = changes();
    return <ErrorBoundary><PageRoot surface="context" over>{() => <MobileWorkspaceDrawer testID={id("workspace")} open={workspaceOpen()} onClose={() => workspaceOpen.set(false)} onVisibleChange={workspaceShown.set} onBrowserBack={layerBack}
      tab={tab()} onTabChange={tab.set} registerPreviewBackHandler={(handler) => { previewBack = handler; }}
      pendingChangesDiff={request && "diff" in request ? request.diff : null} pendingChangesCommit={request && "commit" in request ? request.commit : null}
      onOpenPlan={plan.set} onOpenReceivedPage={received.set} variant="drawer" covered={Boolean(plan() || received() || guestPage() || active())}
      tabOrder={order()} hiddenTabs={hidden()} setTabOrder={(next) => snapshot(useUIStore).setMobileWorkspaceTabOrder(next)}
      workflowsShown={workflowsAvailable() && Boolean(workspaceDirectory())} lead={lead()}
      receivedPagesShown={receivedPagesShown()} waitingPagesCount={waitingPagesCount()} pagesProps={pagesProps}
      renderLead={({ directory, onLeave }) => <LeadSurface testID={id("lead")} directory={directory()} onLeave={onLeave} />}
      directory={workspaceDirectory()} onOpenSession={(sessionId) => void openSession(sessionId)}
      filesProps={{ files: props.workspaceFiles, draftSpace: props.workspaceDraftSpace, renderEditor: props.renderWorkspaceEditor, ...guestFileActions() }}
      browserProps={platform.os === "web" ? {
        previewIsolation: true, effectiveDirectory: props.directory ?? "", draftSpace: props.workspaceDraftSpace,
        renderPane: ({ directory, siteDirectory, visible, testID }) => <FrameBrowserPane testID={testID} initialUrl="" directory={directory}
          siteDirectory={siteDirectory} tabID="mobile-preview" showHome visible={visible()} registerBackHandler={(handler) => { previewBack = handler; }} />,
      } : undefined}
      renderChanges={props.renderWorkspaceChanges} renderTerminal={props.renderWorkspaceTerminal}
      workflowsProps={{ renderPanel: ({ directory, onLeave }) => <WorkflowsSurface directory={directory()} onLeave={onLeave} /> }}
      guestTabs={guestTabs()} clearGuestBadge={(guestId) => snapshot(useGuestBadgeStore).clearBadge(guestId)}
      notesProps={knowledge()}
      renderStatus={(pane) => <MobileWorkspaceStatus testID={id("status")} sessionId={props.sessionId} directory={props.directory}
        visible={pane.visible} onLeave={pane.onLeave} sectionsDialogOpen={pane.sectionsDialogOpen} onSectionsDialogOpenChange={pane.onSectionsDialogOpenChange} />} />}</PageRoot></ErrorBoundary>;
  };

  return <MobileAppScope actions={actions}>
    <View testID={props.testID} class="relative h-full flex-col bg-background text-foreground" style={{ direction: direction(), paddingLeft: safeArea().left, paddingRight: safeArea().right }}>
      <ThemeBackdrop />
      <MobileShellHeader testID={id("header")} covered={sessionsOpen()} sessionsButton={(node) => { sessionsButton = node; }} onOpenSessions={() => sessionsOpen.set(true)} onOpenWorkspace={openWorkspace}
        directory={props.directory} liveSessionTitle={props.liveSessionTitle ?? null} native={props.native} />
      <View testID={id("chat")} accessibilityElementsHidden={sessionsOpen()} class="relative min-h-0 flex-1 overflow-hidden" style={{ paddingBottom: "env(keyboard-inset-height)" }}
        onTouchStart={swipe.onTouchStart} onTouchEnd={swipe.onTouchEnd} onTouchCancel={swipe.onTouchCancel}>
        <ErrorBoundary>{() => props.center({ registerParentSessionBack: (handler) => { parentBack = handler; } })}</ErrorBoundary>
        <ErrorBoundary><MultirunScreen modules={RUN_MODULES} testID={id("run")} /></ErrorBoundary>
      </View>
      <PageRoot surface="sidebar" over>{() => <MobileSessionsSheet testID={id("sessions")} open={sessionsOpen()} onOpenChange={sessionsOpen.set} returnFocus={() => sessionsButton?.focus()} footer={footer()}
        guestPages={guestPages()} onOpenGuestPage={(guestId) => snapshot(useUIStore).setOpenGuestPage(guestId)}
        projects={sessions.projects()} reorderProjects={sessions.reorderProjects} sessionWorkEnabled={sessions.sessionWorkEnabled()}
        settingsShortcut={sessions.settingsShortcut()} openNewSessionDraft={sessions.openNewSessionDraft}
        manualProjects={sessions.manualProjects()} hasChats={sessions.hasChats()} hasMachineProjects={sessions.hasMachineProjects()} rowDisplayProps={sessions.rowDisplayProps()} attentionFocus={sessions.attentionFocus()}
        clearAttentionFocus={sessions.clearAttentionFocus} settings={sessions.settings()} setSettings={sessions.setSettings}
        customSections={sessions.customSections()} setSectionHidden={sessions.setSectionHidden}
        canMarkAllRead={sessions.canMarkAllRead()} markAllRead={sessions.markAllRead} onSearchQueryChange={sessions.onSearchQueryChange}
        searchScopes={sessions.searchScopes()} searchFailure={sessions.searchFailure()} resetMobileRows={sessions.resetMobileRows} closeRevealedRow={sessions.closeRevealedRow}
        onListActive={sessions.onListActive} subscribeDirectoryRequest={sessions.subscribeDirectoryRequest}
        sidebarProps={sessions.sidebarProps()} listProps={sessions.listProps()}
        renderProjectPicker={(picker) => <ProjectPicker {...picker} testID={id("add-project")} />}
        renderWorktreeDialog={(dialog) => <WorktreeCreator {...dialog} testID={id("new-worktree")} />}
        renderProjectEdit={(project, onClose) => <MobileProjectEditHost testID={id("project-edit")} project={project} onClose={onClose} />}
        renderDeleteWorktree={(target, onClose) => <MobileDeleteWorktreeHost testID={id("delete-worktree")} project={target.project} worktree={target.worktree} onClose={onClose} />} />}</PageRoot>
      {drawer()}
      {() => { const value = plan(); return value ? selectedPlan(value) : null; }}
      {() => { const value = received(); return value ? selectedPage(value) : null; }}
      <Each of={guestPageIds()} key={(guestId) => guestId}>{(guestId) => selectedGuestPage(guestId())}</Each>
      {openSurface()}
      <ErrorBoundary><GuestActionHosts /></ErrorBoundary>
    </View>
  </MobileAppScope>;
}

import { computed, effect, safeArea, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import type { MobilePlan } from "@/apps/mobilePlanRequests";
import type { MobileConnectionNotice } from "@/apps/MobileConnectionWelcome";
import type { MobileChangesCommitRequest } from "@/apps/mobileChangesCommitRequest";
import type { MobileChangesInitialDiff } from "@/hooks/useMobileChangesNavigation";
import type { RuntimeAPIs } from "@/lib/api/types";
import { connectMobileWorkspaceOpener, shownMobileWorkspaceTabs } from "@/lib/mobileWorkspaceTabs";
import type { MobileWorkspaceTab } from "@/lib/mobileWorkspaceTabs";
import { isPluginContextPanelMode } from "@/lib/surfaces/modes";
import type { PluginContextPanelMode } from "@/lib/surfaces/modes";
import { useConfigStore } from "@/stores/useConfigStore";
import type { SettingsPageSlug } from "@/lib/settings/metadata";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { direction, t, translate } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { createIpadPanelSlide, createIpadSidebarResize, IPAD_LEFT_SIDEBAR_WIDTH, IPAD_RIGHT_SIDEBAR_WIDTH, IPAD_WORKSPACE_SIDEBAR_MAX_WIDTH } from "../mobile/ipad-sidebar-resize";
import { bindParentSessionBack, onResumeAfterInactive } from "../mobile/native-chrome";
import { select, snapshot } from "../state/bind";
import { getRuntimeKey } from "../state/runtime-switch";
import { AboutSettings } from "./about-settings";
import { AppLinkConfirmDialog } from "./app-link-confirm-dialog";
import { SyncAppEffects } from "./app-effects";
import { ArchiveSessionsView } from "./archive-view";
import { BusyDots } from "./busy-dots";
import { Button } from "./button";
import { ChatView } from "./chat-view";
import { ErrorBoundary } from "./error-boundary/error-boundary";
import { GlobalQuestionDialogs } from "./global-question-dialogs";
import { GuestHosts } from "./guest-hosts";
import { IpadSidebarResizeHandle } from "./ipad-sidebar-resize-handle";
import { MobileAccountSheets } from "./mobile-account-sheets";
import { MobileAppScope } from "./mobile-app-scope";
import { MobileAppUpdateToast } from "./mobile-app-update-toast";
import { MobileFullscreenSurface } from "./mobile-fullscreen-surface";
import { MobileHeader } from "./mobile-header";
import { MobileInstancesSurface } from "./mobile-instances-surface";
import { MobileDisconnectedHome } from "./mobile-offline-pages";
import { MobileSessionsSheet } from "./mobile-sessions-sheet";
import { MobileToaster } from "./mobile-toaster";
import { MobileWorkspaceDrawer } from "./mobile-workspace-drawer";
import { NodePlanView } from "./node-plan-view";
import { OpenChamberLogo } from "./openchamber-logo/openchamber-logo";
import { OpenCodeCompatibilityGate } from "./open-code-compatibility-gate";
import type { CompatibilityGateHost } from "./open-code-compatibility-gate";
import { OpenCodeTrustDialog } from "./open-code-trust-dialog";
import { OpenCodeUpdateToast } from "./open-code-update-toast";
import { OverviewPage } from "./overview-view";
import { planSendHost } from "./plan-send";
import { PlanView } from "./plan-view";
import { ReceivedPagePanel } from "./received-page-panel";
import { RunOverview } from "./run-overview";
import { ScheduledTasksView } from "./scheduled-tasks-dialog";
import { ScrollableOverlay } from "./scrollable-overlay";
import { ServerUnavailableScreen } from "./server-unavailable-screen";
import { SettingsView } from "./settings-view";
import { SnippetQuickCreateDialog } from "./snippet-quick-create-dialog";
import { MobileSourceBoard } from "./source-board-view";
import { SpaceAccessDialog } from "./space-access-dialog";
import { SpaceActionsSheet, SpaceDeleteDialog } from "./space-actions";
import { SpaceApplyDialog } from "./space-apply-dialog";
import { SpaceSetupOutputDialog } from "./space-setup-output";
import { ConfigUpdateScreen } from "./config-update-overlay";
import { AppStartupOverlay } from "./startup-overlays";
import { UsageStatsView } from "./usage-stats-view";
import { PageRoot } from "../web/page/page-root";

type Surface = "archive" | "board" | "overview" | "instances" | "scheduled" | "settings" | "update" | "usage";
type SettingsStage = "nav" | "page-content";
type Received = { receivedId: string; title: string };
type GuestPage = { id: string; name: string; pageTitle?: string };
type BackHandler = () => boolean;
type SidebarPanel = { width: number; placed: boolean; inPlace: boolean; isResizing: boolean };
type Layout = "phone" | "tablet" | "one-panel" | "two-panels";
type Insets = { left: number; right: number };
type ChangeRequest = { diff: MobileChangesInitialDiff } | { commit: MobileChangesCommitRequest };
type Connection = {
  native: boolean;
  android?: boolean;
  hasRuntimeEndpoint: boolean;
  reachedCurrentServer?: boolean;
  fontsReady: boolean;
  showRecovery?: boolean;
  autoConnectDone?: boolean;
  autoConnectLabel?: string | null;
  notice?: MobileConnectionNotice | null;
  restoringSession?: boolean;
};
type ChangesOptions = { diffPath?: string | null; staged?: boolean; scope?: "turn"; turnId?: string; sessionId?: string | null; directory?: string | null };
type MobileActions = {
  showChat: () => void;
  openChanges: (options?: ChangesOptions) => void;
  openFiles: () => void;
  openSourceBoard: () => void;
  openPlan: (plan: MobilePlan) => void;
  openReceivedPage: (page: Received) => void;
};
type Navigation = MobileActions & {
  back: BackHandler;
  openSessions: () => void;
  openWorkspace: () => void;
  openSettings: (stage: SettingsStage) => void;
  openSurface: (surface: Surface) => void;
  leftEdge: () => void;
  rightEdge: () => void;
  registerParentSessionBack: (handler: (() => void) | null) => void;
};
export type MobileAppHost = {
  onConnected?: () => void;
  onCancelConnection?: () => void;
  onActiveConnectionDeleted?: () => void;
  onResume?: () => void;
  connectNavigation?: (navigation: Navigation) => () => void;
  closeTopmostBackLayer?: BackHandler;
  closeAllBackLayers?: () => void;
  setHasBackLayer?: (open: boolean) => void;
  onPanelVisibilityChange?: (side: "left" | "right", open: boolean) => void;
  onResize?: (side: "left" | "right", width: number) => void;
  setChatInsets?: (insets: Insets) => void;
  focusComposer?: () => void;
  renderGuestPage?: (guestId: string) => JSX.Element;
  connectGestures?: (handlers: { left: () => void; right: () => void }) => () => void;
};
export type MobileAppProps = {
  apis: RuntimeAPIs;
  connection?: Connection;
  compatibility?: CompatibilityGateHost;
  layout?: Layout;
  leftPanel?: SidebarPanel;
  rightPanel?: SidebarPanel;
  guestPages?: readonly GuestPage[];
  extensionTabs?: readonly PluginContextPanelMode[];
  mobileSettingsPages?: readonly SettingsPageSlug[];
  sharedPagesShown?: boolean;
  webUpdateAvailable?: boolean;
  configUpdating?: boolean;
  host?: MobileAppHost;
  testID?: string;
};

const WEB_START: Connection = { native: false, hasRuntimeEndpoint: false, fontsReady: false };
const NO_EXTENSIONS: readonly PluginContextPanelMode[] = [];
const SURFACES = {
  archive: "sessions.archivePage.title", board: "sourceBoard.title", overview: "overview.title", instances: "mobile.menu.instances",
  scheduled: "sessions.scheduledTasks.dialog.title", settings: "mobile.menu.settings", update: "mobile.menu.update", usage: "usageStats.title",
} satisfies Record<Surface, I18nKey>;

function MobileShell(props: MobileAppProps) {
  const active = signal<Surface | null>(null);
  const sessions = signal(false);
  const workspace = signal(false);
  const layout = () => props.layout ?? "phone";
  const tablet = () => layout() !== "phone";
  const persistent = () => layout() === "one-panel" || layout() === "two-panels";
  const sidebar = signal(persistent());
  const plan = signal<MobilePlan | null>(null);
  const received = signal<Received | null>(null);
  const stage = signal<SettingsStage>("nav");
  const changes = signal<ChangeRequest | null>(null);
  const order = select(useUIStore, (state) => state.mobileWorkspaceTabOrder);
  const hidden = select(useUIStore, (state) => state.mobileWorkspaceHiddenTabs);
  const runOverview = select(useUIStore, (state) => state.runOverviewKey);
  const openGuestPageId = select(useUIStore, (state) => state.openGuestPageId);
  const overview = select(useUIStore, (state) => state.overviewFeatureAvailable);
  const extensions = () => props.extensionTabs ?? NO_EXTENSIONS;
  const tabs = computed(() => shownMobileWorkspaceTabs(order(), hidden(), [...extensions()]));
  const tab = signal<MobileWorkspaceTab>(tabs()[0]);
  const guest = computed(() => props.guestPages?.find((entry) => entry.id === openGuestPageId()) ?? null);
  const native = () => props.connection?.native === true;
  const variant = () => tablet() ? "dialog" : "fullscreen";
  const id = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  let displaced: "left" | "right" | null = null;
  let settingsBack: BackHandler | null = null;
  let previewBack: BackHandler | null = null;
  let parentBack: (() => void) | null = null;

  const closeGuest = () => snapshot(useUIStore).setOpenGuestPage(null);
  const closeSurface = () => { active.set(null); plan.set(null); };
  const openSettings = (next: SettingsStage) => { stage.set(next); active.set("settings"); };
  const setSidebar = (open: boolean) => {
    if (sidebar() === open) return;
    sidebar.set(open);
    props.host?.onPanelVisibilityChange?.("left", open);
  };
  const setWorkspace = (open: boolean) => {
    if (workspace() === open) return;
    workspace.set(open);
    props.host?.onPanelVisibilityChange?.("right", open);
  };
  const showSidebar = () => {
    if (layout() === "one-panel" && workspace()) { displaced = "right"; setWorkspace(false); }
    setSidebar(true);
  };
  const showWorkspace = () => {
    if (layout() === "one-panel" && sidebar()) { displaced = "left"; setSidebar(false); }
    setWorkspace(true);
  };
  const closeWorkspace = () => {
    setWorkspace(false);
    if (displaced === "left") { displaced = null; setSidebar(true); }
  };
  const closeSidebar = () => {
    setSidebar(false);
    if (displaced === "right") { displaced = null; setWorkspace(true); }
  };
  const revealSessions = () => { if (tablet()) showSidebar(); else sessions.set(true); };
  const openWorkspace = () => {
    const current = tab();
    if (!tabs().some((entry) => entry === current) && current !== "workflows" && (current !== "pages" || !props.sharedPagesShown)) tab.set(tabs()[0]);
    showWorkspace();
  };
  const openFiles = () => { changes.set(null); tab.set("files"); showWorkspace(); };
  const openChanges = (options: ChangesOptions = {}) => {
    const { diffPath, staged, ...location } = options;
    changes.set(diffPath ? { diff: { ...location, path: diffPath, staged: staged === true } } : null);
    tab.set("changes");
    showWorkspace();
  };
  const showChat = () => {
    props.host?.closeAllBackLayers?.();
    received.set(null);
    closeSurface();
    closeGuest();
    closeWorkspace();
    sessions.set(false);
    snapshot(useUIStore).setRunOverviewKey(null);
  };
  const mobileActions: MobileActions = {
    showChat, openChanges, openFiles, openSourceBoard: () => active.set("board"), openPlan: plan.set, openReceivedPage: received.set,
  };
  const layerBack = (): boolean => {
    if (props.host?.closeTopmostBackLayer?.()) return true;
    if (received()) { received.set(null); return true; }
    if (plan()) { plan.set(null); return true; }
    if (guest()) { closeGuest(); return true; }
    if (active() === "settings" && settingsBack?.()) return true;
    if (active()) { closeSurface(); return true; }
    if (workspace()) {
      if (tab() === "preview" && previewBack?.()) return true;
      closeWorkspace(); return true;
    }
    if (sessions()) { sessions.set(false); return true; }
    return false;
  };
  const back = (): boolean => {
    if (layerBack()) return true;
    if (!props.connection?.android || runOverview() !== null || !parentBack) return false;
    parentBack();
    return true;
  };
  bindParentSessionBack({ onBack: layerBack, overviewOpen: () => runOverview() !== null, returnToParent: () => parentBack });
  const navigation: Navigation = {
    ...mobileActions, back, openSessions: revealSessions, openWorkspace, openSettings, openSurface: active.set,
    leftEdge: () => direction() === "rtl" ? openWorkspace() : revealSessions(),
    rightEdge: () => direction() === "rtl" ? revealSessions() : openWorkspace(),
    registerParentSessionBack: (handler) => { parentBack = handler; },
  };
  effect(() => props.host?.connectNavigation?.(navigation));
  effect(() => props.host?.connectGestures?.({ left: navigation.leftEdge, right: navigation.rightEdge }));
  effect(() => {
    const open = Boolean(plan() || received() || guest() || active() || workspace() || sessions());
    const setLayer = props.host?.setHasBackLayer;
    setLayer?.(open);
    return () => setLayer?.(false);
  });
  effect(() => connectMobileWorkspaceOpener((request) => {
    closeGuest();
    if (request.tab === "changes" && request.commit) changes.set({ commit: { scope: "commit", directory: request.commit.directory } });
    tab.set(request.tab);
    showWorkspace();
  }));
  effect(() => useSessionUIStore.subscribe((state, previous) => {
    if (state.currentSessionId && state.currentSessionId !== previous.currentSessionId) snapshot(useUIStore).setRunOverviewKey(null);
  }));
  effect(() => { if (runOverview()) sessions.set(false); });
  effect(() => {
    const current = tab();
    if (isPluginContextPanelMode(current) && !extensions().includes(current)) tab.set(tabs()[0]);
  });
  effect(() => { if (openGuestPageId() && !guest()) untracked(closeGuest); });
  let previousLayout = layout();
  effect(() => {
    const next = layout();
    untracked(() => {
      if (next === "phone") closeSidebar();
      else if (previousLayout === "phone" && !workspace()) showSidebar();
      if (next === "two-panels" && displaced) {
        if (displaced === "left") setSidebar(true); else setWorkspace(true);
        displaced = null;
      }
      if (next === "one-panel" && sidebar() && workspace()) { displaced = "left"; setSidebar(false); }
      previousLayout = next;
    });
  });

  const leftResize = createIpadSidebarResize({ side: "left", storageKey: "openchamber.ipad.leftSidebarWidth", defaultWidth: IPAD_LEFT_SIDEBAR_WIDTH, direction });
  const rightResize = createIpadSidebarResize({
    side: "right", storageKey: "openchamber.ipad.rightSidebarWidth", defaultWidth: IPAD_RIGHT_SIDEBAR_WIDTH, maxWidth: IPAD_WORKSPACE_SIDEBAR_MAX_WIDTH, direction,
  });
  const leftSlide = createIpadPanelSlide(() => tablet() && sidebar());
  const rightSlide = createIpadPanelSlide(() => persistent() && workspace());
  const leftPanel = (): SidebarPanel => props.leftPanel
    ?? { width: leftResize.width(), placed: leftSlide.placed(), inPlace: leftSlide.inPlace(), isResizing: leftResize.isResizing() };
  const rightPanel = (): SidebarPanel => props.rightPanel
    ?? { width: rightResize.width(), placed: rightSlide.placed(), inPlace: rightSlide.inPlace(), isResizing: rightResize.isResizing() };
  effect(() => { const width = leftResize.width(); untracked(() => props.host?.onResize?.("left", width)); });
  effect(() => { const width = rightResize.width(); untracked(() => props.host?.onResize?.("right", width)); });
  const leftWidth = () => tablet() && leftPanel().placed ? leftPanel().width : 0;
  const rightWidth = () => persistent() && rightPanel().placed ? rightPanel().width : 0;
  const leftTranslation = () => !leftPanel().inPlace ? leftWidth() * (direction() === "rtl" ? 1 : -1) : 0;
  const rightTranslation = () => !rightPanel().inPlace ? rightWidth() * (direction() === "rtl" ? -1 : 1) : 0;
  effect(() => {
    const setInsets = props.host?.setChatInsets;
    setInsets?.({ left: leftWidth(), right: rightWidth() });
    return () => setInsets?.({ left: 0, right: 0 });
  });
  const leave = () => { closeSurface(); sessions.set(false); };
  const leaveList = () => { leave(); if (tablet() && !persistent()) closeSidebar(); };
  const footer = () => ({
    instanceLabel: native() ? props.connection?.autoConnectLabel ?? null : null,
    onOpenInstances: native() ? () => active.set("instances") : undefined,
    onOpenSettings: () => openSettings("nav"),
    onOpenUsage: () => active.set("usage"),
    onOpenScheduled: () => active.set("scheduled"),
    onOpenArchive: () => active.set("archive"),
    onOpenOverview: overview() ? () => active.set("overview") : undefined,
    onOpenSourceBoard: mobileActions.openSourceBoard,
    onOpenUpdate: !native() && props.webUpdateAvailable ? () => active.set("update") : undefined,
  });
  const drawer = () => {
    const req = changes();
    return <ErrorBoundary><MobileWorkspaceDrawer open={persistent() ? rightPanel().placed : workspace()} closing={!workspace()}
      onClose={closeWorkspace} tab={tab()} onTabChange={tab.set} registerPreviewBackHandler={(handler: BackHandler | null) => { previewBack = handler; }}
      pendingChangesDiff={req && "diff" in req ? req.diff : null} pendingChangesCommit={req && "commit" in req ? req.commit : null}
      onOpenPlan={plan.set} onOpenReceivedPage={received.set} variant={persistent() ? "panel" : "drawer"}
      covered={persistent() ? layout() === "one-panel" && sidebar() : Boolean(plan() || received() || guest() || active())} /></ErrorBoundary>;
  };
  const selectedPlan = (value: MobilePlan) => <MobileFullscreenSurface open variant={variant()} onClose={() => plan.set(null)} ariaLabel={value.title} title={value.title}>
    <ErrorBoundary>{value.nodePlan ? <NodePlanView plan={value.nodePlan} /> : <PlanView savedProjectPlan={{ projectRef: value.projectRef, planId: value.id }} {...planSendHost(value.projectRef, value.id)}
      onClose={() => plan.set(null)} onNavigatedToChat={() => { closeSurface(); closeWorkspace(); }} />}</ErrorBoundary>
  </MobileFullscreenSurface>;
  const selectedPage = (value: Received) => <MobileFullscreenSurface open variant={variant()} onClose={() => received.set(null)} ariaLabel={value.title} title={value.title}>
    <ErrorBoundary><ReceivedPagePanel receivedId={value.receivedId} onAddedToChat={() => {
      received.set(null); closeWorkspace(); props.host?.focusComposer?.();
    }} /></ErrorBoundary>
  </MobileFullscreenSurface>;
  const selectedGuest = (value: GuestPage) => <MobileFullscreenSurface open variant={variant()} dialogAlign="app" onClose={closeGuest}
    ariaLabel={value.pageTitle ?? value.name} title={value.pageTitle ?? value.name} disableEscapeDismiss>
    <ErrorBoundary>{props.host?.renderGuestPage?.(value.id)}</ErrorBoundary>
  </MobileFullscreenSurface>;
  const surface = (name: Surface) => {
    switch (name) {
      case "instances": return <MobileInstancesSurface onConnect={closeSurface} onActiveConnectionDeleted={() => props.host?.onActiveConnectionDeleted?.()} />;
      case "settings": return <PageRoot surface="settings">{() => <SettingsView forceMobile isWindowed initialMobileStage={stage()}
        registerBackHandler={(handler: BackHandler | null) => { settingsBack = handler; }} visiblePageSlugs={props.mobileSettingsPages ? [...props.mobileSettingsPages] : undefined} onClose={closeSurface} />}</PageRoot>;
      case "usage": return <UsageStatsView />;
      case "scheduled": return <ScheduledTasksView layout="mobile" onLeave={(reason: string) => { leave(); if (reason === "file") openFiles(); }} />;
      case "board": return <MobileSourceBoard onLeave={leave} onClose={closeSurface} />;
      case "overview": return <OverviewPage layout="mobile" onLeave={leaveList} />;
      case "archive": return <ArchiveSessionsView layout="mobile" onLeave={leaveList} />;
      case "update": return <ScrollableOverlay outerClass="h-full" contentClass="px-5 py-4" disableHorizontal><AboutSettings initialUpdateDialogOpen /></ScrollableOverlay>;
    }
  };
  const openSurface = () => {
    const name = active();
    if (!name || (name === "instances" && !native()) || (name === "overview" && !overview())) return null;
    const headerless = name === "settings" || name === "board";
    const title = translate(SURFACES[name]);
    return <MobileFullscreenSurface open variant={variant()} dialogAlign="app" onClose={closeSurface} ariaLabel={title} title={headerless ? undefined : title} headerless={headerless}>
      <ErrorBoundary>{surface(name)}</ErrorBoundary>
    </MobileFullscreenSurface>;
  };
  return <MobileAppScope actions={mobileActions}>
    <View testID={id("shell")} class="h-full flex-row bg-background text-foreground" style={{ direction: direction(), paddingLeft: safeArea().left, paddingRight: safeArea().right }}>
      {tablet() ? <View testID={id("sidebar")} class="relative h-full shrink-0 overflow-hidden" style={{ width: leftWidth() }} accessibilityElementsHidden={!sidebar()}>
        <View class={`h-full shrink-0 border-e border-edge bg-background transition-transform duration-200 ${leftPanel().isResizing || !sidebar() ? "pointer-events-none" : ""}`}
          style={{ width: leftPanel().width, transform: [{ translateX: leftTranslation() }] }}>
          <ErrorBoundary><MobileSessionsSheet open={leftPanel().placed} variant="sidebar" onOpenChange={(open: boolean) => {
            if (!open && !persistent()) closeSidebar();
          }} footer={footer()} /></ErrorBoundary>
        </View>
        {sidebar() ? <IpadSidebarResizeHandle side="left" isResizing={leftPanel().isResizing} ariaLabel={t("sidebar.resize.leftPanelAria")}
          handleProps={leftResize.handleProps} testID={id("sidebar-resize")} /> : null}
      </View> : null}
      <View testID={id("chat")} class="h-full min-w-0 flex-1">
        <MobileHeader onOpenSessions={() => tablet() ? sidebar() ? closeSidebar() : showSidebar() : sessions.set(true)}
          onOpenWorkspace={openWorkspace} compactTitle={tablet()} />
        <View class="relative min-h-0 flex-1 overflow-hidden">
          <ErrorBoundary><ChatView registerParentSessionBack={navigation.registerParentSessionBack} /></ErrorBoundary>
          <ErrorBoundary><RunOverview /></ErrorBoundary>
        </View>
      </View>
      {!tablet() ? <MobileSessionsSheet open={sessions()} onOpenChange={sessions.set} footer={footer()} /> : null}
      {persistent() ? <View testID={id("workspace")} class="relative h-full shrink-0 overflow-hidden" style={{ width: rightWidth() }} accessibilityElementsHidden={!rightWidth()}>
        <View class={`h-full min-h-0 shrink-0 border-s border-edge bg-background transition-transform duration-200 ${rightPanel().isResizing || !workspace() ? "pointer-events-none" : ""}`}
          style={{ width: rightPanel().width, transform: [{ translateX: rightTranslation() }] }}>{drawer()}</View>
        {workspace() ? <IpadSidebarResizeHandle side="right" isResizing={rightPanel().isResizing} ariaLabel={t("sidebar.resize.rightPanelAria")}
          handleProps={rightResize.handleProps} testID={id("workspace-resize")} /> : null}
      </View> : drawer()}
      {() => { const value = plan(); return value ? selectedPlan(value) : null; }}
      {() => { const value = received(); return value ? selectedPage(value) : null; }}
      {() => { const value = guest(); return value ? selectedGuest(value) : null; }}
      <ErrorBoundary><GuestHosts /></ErrorBoundary>
      {openSurface()}
    </View>
  </MobileAppScope>;
}

function MobileRoot(props: MobileAppProps) {
  const initialized = select(useConfigStore, (state) => state.isInitialized);
  const connected = select(useConfigStore, (state) => state.isConnected);
  const phase = select(useConfigStore, (state) => state.connectionPhase);
  const spaces = select(useUIStore, (state) => state.isolatedSpacesEnabled);
  const connection = () => props.connection ?? WEB_START;
  const reconnecting = () => !connected() && (connection().native ? connection().reachedCurrentServer : phase() === "reconnecting");
  const unavailable = () => <ServerUnavailableScreen apis={props.apis} reprobe={props.host?.onResume ? async () => props.host?.onResume?.() : undefined} />;
  const splash = (animated = true, children?: JSX.Element) => <View testID={props.testID} class="relative min-h-0 flex-1 items-center justify-center bg-background text-foreground">
    <OpenChamberLogo width={120} height={120} isAnimated={animated} variant="splash" />
    {children}
  </View>;
  const recovery = (native: boolean) => <View class="items-center gap-2 px-6 text-center">
    <Text role="header" accessibilityLevel={1} class="text-lg font-semibold">{t("sessionAuth.error.networkTitle")}</Text>
    <Text class="text-[14px] leading-[21px] text-muted-foreground">{t(native ? "mobile.connect.recovery.description" : "sessionAuth.error.networkDescription")}</Text>
    {native ? <Button testID={props.testID ? `${props.testID}-cancel` : undefined} variant="outline" label={t("mobile.connect.cancelPassword")}
      onPress={() => props.host?.onCancelConnection?.()} /> : null}
  </View>;
  effect(() => { snapshot(useUIStore).setIsMobile(true); });
  onResumeAfterInactive(() => props.host?.onResume?.());
  const boot = () => {
    const state = connection();
    if (!state.fontsReady) return splash(true, state.native && state.hasRuntimeEndpoint ? unavailable() : null);
    if (state.native && (!state.hasRuntimeEndpoint || (!connected() && !reconnecting()))) {
      if (state.hasRuntimeEndpoint) return splash(!state.showRecovery, <>{unavailable()}{state.showRecovery ? recovery(true) : null}</>);
      if (!state.autoConnectDone) return splash(true, state.autoConnectLabel ? <View class="absolute top-1/2 mt-[5.25rem] items-center gap-0.5 px-6">
        <Text class="text-muted-foreground">{t("mobile.connect.splash.connectingTo")}</Text>
        <View class="flex-row items-center"><Text>{state.autoConnectLabel}</Text><BusyDots /></View>
      </View> : null);
      return <View testID={props.testID} class="flex-1"><MobileDisconnectedHome onConnected={() => props.host?.onConnected?.()} notice={state.notice ?? null} /></View>;
    }
    if (!connected() && !reconnecting()) return state.showRecovery ? <View testID={props.testID} class="flex-1 items-center justify-center bg-background">{recovery(false)}</View> : splash();
    return null;
  };
  const content = () => {
    const loader = boot();
    if (loader) return loader;
    return <ErrorBoundary><View testID={props.testID} class="h-full bg-background text-foreground">
      {connection().native ? unavailable() : null}
      <AppStartupOverlay ready={!connection().native || !connection().restoringSession} animated />
      <SyncAppEffects backgroundWorkEnabled={initialized()} />
      <OpenCodeUpdateToast /><MobileAppUpdateToast />
      {() => { getRuntimeKey(); return <MobileShell {...props} />; }}
      <AppLinkConfirmDialog /><SnippetQuickCreateDialog /><GlobalQuestionDialogs /><OpenCodeTrustDialog />
      {spaces() ? <><SpaceAccessDialog /><SpaceActionsSheet /><SpaceApplyDialog /><SpaceDeleteDialog /><SpaceSetupOutputDialog /></> : null}
      <MobileToaster /><MobileAccountSheets />
      {initialized() ? <ConfigUpdateScreen updating={props.configUpdating} /> : null}
    </View></ErrorBoundary>;
  };
  return () => content();
}

export function MobileApp(props: MobileAppProps) {
  return <OpenCodeCompatibilityGate enabled={!props.connection?.native || props.connection.hasRuntimeEndpoint} host={props.compatibility}>
    <MobileRoot {...props} />
  </OpenCodeCompatibilityGate>;
}

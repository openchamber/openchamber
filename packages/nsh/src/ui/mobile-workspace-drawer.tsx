import { cleanup, computed, effect, keyboardFrame, platform, safeAreaInsets, Scroll, signal, Text, untracked, View, windowSize } from "nsh";
import type { GestureResponderEvent, JSX } from "nsh";
import { Dialog } from "nsh/base";

import type { MobileChangesCommitRequest } from "@/apps/mobileChangesCommitRequest";
import type { MobileChangesInitialDiff } from "@/hooks/useMobileChangesNavigation";
import { orderMobileWorkspaceTabs, stripMobileWorkspaceTabs, withLeadTab, withReceivedPagesTab, withWorkflowsTab } from "@/lib/mobileWorkspaceTabs";
import type { MobileWorkspaceTab } from "@/lib/mobileWorkspaceTabs";
import type { ProjectRef } from "@/lib/projectContextApi";
import { subscribeRuntimeEndpointWillChange } from "@/lib/runtime-switch";
import { isPluginContextPanelMode, pluginIdFromMode } from "@/lib/surfaces/modes";
import type { PluginContextPanelMode } from "@/lib/surfaces/modes";

import { direction, t } from "../lib/i18n";
import { memo } from "../state/bind";
import { shallow } from "../state/zustand-shallow";
import { browserBackPressed } from "../mobile/browser-back";
import { dialogOpen } from "./dialog/open-dialogs";
import { ErrorBoundary } from "./error-boundary/error-boundary";
import { GuestModePane } from "./guest-mode-pane";
import { GuestIcon } from "./guest-rail-icon";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { browserPreviewAvailable } from "../lib/browser/preview-availability";
import { MobileBrowserSurface } from "./mobile-browser-surface";
import { MobileChangesSurface } from "./mobile-changes-surface";
import { MobileFilesSurface } from "./mobile-files-surface";
import { fullWindowDialogTopInset, MOBILE_HEADER_BUTTON_CLASS, MOBILE_HEADER_CLASS, MOBILE_HEADER_TITLE_CLASS } from "./mobile-header/mobile-header";
import { createDrawerSlide } from "./motion/drawer-slide";
import { MobileStatusPane } from "./mobile-status-pane";
import { MobileWorkflowsPanel } from "./mobile-workflows-panel";
import { MobileWorkspacePanel } from "./mobile-workspace-panel";
import { PauseClock } from "./pause-clock";
import { ProjectContextPanel } from "./right-sidebar-tabs";
import { SharedPagesList } from "./shared-pages-list";
import { SortableTabsStrip } from "./sortable-tabs-strip";
import type { SortableTabsStripItem } from "./sortable-tabs-strip";
import { TerminalView } from "./terminal-view";
import { WaitingReceivedPagesBadge } from "./waiting-received-pages-badge";
import { bindEscapeWithHint } from "./tooltip-escape";
import { typography } from "./typography";
import { onFingerLift } from "../web/page/finger-lift";
import { PageRoot } from "../web/page/page-root";

export type MobileGuestTab = {
  mode: PluginContextPanelMode;
  label: string;
  icon: Parameters<typeof GuestIcon>[0]["icon"];
  iconSrc?: string;
  count?: number;
};

export type MobileWorkspaceDrawerProps = {
  open: boolean;
  closing?: boolean;
  onClose: () => void;
  onVisibleChange?: (visible: boolean) => void;
  onBrowserBack?: () => void;
  tab: MobileWorkspaceTab;
  onTabChange: (tab: MobileWorkspaceTab) => void;
  registerPreviewBackHandler: (handler: (() => boolean) | null) => void;
  pendingChangesDiff: MobileChangesInitialDiff | null;
  pendingChangesCommit: MobileChangesCommitRequest | null;
  onOpenPlan: (plan: { id: string; title: string; projectRef: ProjectRef }) => void;
  onOpenReceivedPage: (page: { receivedId: string; title: string }) => void;
  variant?: "drawer" | "panel";
  covered?: boolean;
  direction?: "ltr" | "rtl";
  tabOrder?: readonly string[];
  hiddenTabs?: readonly string[];
  setTabOrder?: (order: MobileWorkspaceTab[]) => void;
  guestTabs?: readonly MobileGuestTab[];
  guestCatalogUnavailable?: boolean;
  clearGuestBadge?: (guestId: string) => void;
  receivedPagesShown?: boolean;
  waitingPagesCount?: number;
  workflowsShown?: boolean;
  lead?: boolean;
  renderLead?: (panel: { directory: () => string | null; onLeave: () => void }) => JSX.Element;
  directory?: string | null;
  reportKnowledgePanelOpen?: (open: boolean) => void;
  onOpenSession?: (sessionId: string) => void;
  escapeOwnedByEditor?: () => boolean;
  edgeSwipeOwner?: (touch: GestureResponderEvent, fromLeft: boolean) => "content" | "content-end" | "drawer";
  statusProps?: Omit<Parameters<typeof MobileStatusPane>[0], "visible" | "onLeave" | "sectionsDialogOpen" | "onSectionsDialogOpenChange">;
  renderStatus?: (pane: Parameters<typeof MobileStatusPane>[0]) => JSX.Element;
  changesProps?: Omit<Parameters<typeof MobileChangesSurface>[0], "visible" | "closing" | "initialDiff" | "initialCommit" | "onNavigatedToChat">;
  renderChanges?: (props: Parameters<typeof MobileChangesSurface>[0]) => JSX.Element;
  filesProps?: Omit<Parameters<typeof MobileFilesSurface>[0], "visible">;
  terminalProps?: Omit<Parameters<typeof TerminalView>[0], "visible">;
  renderTerminal?: (visible: () => boolean) => JSX.Element;
  browserProps?: Omit<Parameters<typeof MobileBrowserSurface>[0], "visible" | "registerBackHandler">;
  notesProps?: Omit<Parameters<typeof ProjectContextPanel>[0], "visible" | "onActionComplete" | "onOpenPlan">;
  pagesProps?: Omit<Parameters<typeof SharedPagesList>[0], "onOpenReceived" | "onOpenSession">;
  workflowsProps?: Omit<Parameters<typeof MobileWorkflowsPanel>[0], "directory" | "onLeave">;
  testID?: string;
};

const icon = (name: IconName) => <Icon name={name} class="h-3.5 w-3.5" />;

export function MobileWorkspaceDrawer(props: MobileWorkspaceDrawerProps) {
  const panel = computed(() => props.variant === "panel");
  const rtl = () => (props.direction ?? direction()) === "rtl";
  const statusSections = signal(false);
  const slide = createDrawerSlide({ open: () => props.open, edge: () => (rtl() ? -1 : 1) * windowSize().width, enabled: () => !panel() });
  const visible = slide.visible;
  effect(() => { props.onVisibleChange?.(visible()); });
  const insets = safeAreaInsets();
  const visited = signal<ReadonlySet<MobileWorkspaceTab>>(new Set(props.open ? [props.tab] : []));
  const extensions = () => props.guestTabs?.map((guest) => guest.mode) ?? [];
  let lastGuest: MobileWorkspaceTab | null = null;
  const runtimeGeneration = signal(0);
  cleanup(subscribeRuntimeEndpointWillChange(({ runtimeKey, previousRuntimeKey }) => {
    if (runtimeKey === previousRuntimeKey) return;
    visited.set(new Set([...untracked(visited)].filter((id) => !isPluginContextPanelMode(id))));
    runtimeGeneration.update((count) => count + 1);
  }));
  effect(() => {
    runtimeGeneration();
    const known = extensions();
    const tab = props.tab;
    const open = props.open;
    const next = new Set([...untracked(visited)].filter((id) => !isPluginContextPanelMode(id) || known.includes(id)));
    if (open && (!isPluginContextPanelMode(tab) || known.includes(tab))) next.add(tab);
    visited.set(next);
    if (open && isPluginContextPanelMode(tab) && tab !== lastGuest) props.clearGuestBadge?.(pluginIdFromMode(tab));
    lastGuest = open ? tab : null;
  });
  effect(() => {
    props.reportKnowledgePanelOpen?.(props.open && !props.closing);
  });
  cleanup(() => props.reportKnowledgePanelOpen?.(false));
  effect(() => {
    if (!props.open || props.tab === "terminal") return;
    return bindEscapeWithHint(() => { if (!dialogOpen() && !props.escapeOwnedByEditor?.()) props.onClose(); }, { when: "always", passThrough: true });
  });

  const tabs = memo(() => {
    const ordered = stripMobileWorkspaceTabs(props.tabOrder ?? [], props.hiddenTabs ?? [], props.tab, extensions());
    const pages = props.receivedPagesShown || props.tab === "pages" ? withReceivedPagesTab(ordered) : ordered;
    const workflows = props.workflowsShown || props.tab === "workflows" ? withWorkflowsTab(pages) : pages;
    return props.lead ? withLeadTab(workflows) : workflows;
  }, shallow);
  const reorder = (active: string, over: string) => {
    const all = orderMobileWorkspaceTabs(props.tabOrder ?? [], extensions());
    const from = all.findIndex((tab) => tab === active);
    const to = all.findIndex((tab) => tab === over);
    if (from === -1 || to === -1 || from === to) return;
    const [moving] = all.splice(from, 1);
    if (!moving) return;
    all.splice(to, 0, moving);
    props.setTabOrder?.(all);
  };
  const id = (part: string) => `${props.testID ?? "mobile-workspace"}-${part}`;
  const tabItem = (tab: MobileWorkspaceTab): SortableTabsStripItem => {
    const count = props.waitingPagesCount ?? 0;
    const pagesLabel = t("contextPanel.mode.pages");
    const waitingPages = count > 0 ? t("chat.sharedPage.list.waitingCount", { count }) : null;
    const builtIns = {
      status: () => ({ label: t("chat.workStatus.ariaLabel"), icon: icon("list-indefinite") }),
      changes: () => ({ label: t("mobile.menu.git"), icon: icon("git-branch") }),
      files: () => ({ label: t("mobile.menu.files"), icon: icon("file-text") }),
      terminal: () => ({ label: t("mobile.menu.terminal"), icon: icon("terminal") }),
      preview: () => ({ label: t("contextPanel.mode.browser"), icon: icon("global") }),
      notes: () => ({ label: t("contextRail.surface.notes"), icon: icon("sticky-note") }),
      pages: () => ({ label: pagesLabel, title: waitingPages ? `${pagesLabel} · ${waitingPages}` : pagesLabel,
        labelledName: waitingPages ? `${waitingPages} ${pagesLabel}` : undefined,
        icon: <View class="relative">{icon("pages")}{count > 0 ? <WaitingReceivedPagesBadge testID={id("waiting")} count={count} class="-end-1.5 -top-1.5" /> : null}</View> }),
      lead: () => ({ label: t("overview.title"), icon: icon("lead") }),
      workflows: () => ({ label: t("contextPanel.mode.workflows"), icon: icon("flow-chart") }),
    };
    if (!isPluginContextPanelMode(tab)) return { id: tab, ...builtIns[tab]() };
    const guest = props.guestTabs?.find((item) => item.mode === tab);
    const label = guest?.label ?? pluginIdFromMode(tab);
    const badge = guest?.count ?? 0;
    return {
      id: tab, label, title: badge > 0
        ? t(badge === 1 ? "contextRail.surface.plugin.badgeAriaSingle" : "contextRail.surface.plugin.badgeAriaPlural", { label, count: badge }) : label,
      icon: <View class="relative">
        {guest ? <GuestIcon icon={guest.icon} iconSrc={guest.iconSrc} class="h-3.5 w-3.5" /> : null}
        {badge > 0 ? <View accessibilityElementsHidden class="absolute -top-1.5 -end-1.5 h-3.5 min-w-3.5 items-center justify-center rounded-full bg-status-info px-0.5">
          <Text class="text-[0.5625rem] font-medium leading-none text-status-info-foreground">{badge > 99 ? "99+" : badge}</Text>
        </View> : null}
      </View>,
    };
  };
  const items = () => tabs().map(tabItem);
  const shown = (tab: MobileWorkspaceTab) => props.open && props.tab === tab;
  const hide = (tab: MobileWorkspaceTab) => props.tab === tab ? "" : " hidden";
  const changeKey = () => props.pendingChangesDiff ? `${props.pendingChangesDiff.path}:${props.pendingChangesDiff.staged}` : "changes";
  const onReceived = (page: { receivedId: string }, title: string) => props.onOpenReceivedPage({ receivedId: page.receivedId, title });
  const openSession = (sessionId: string) => { props.onClose(); props.onOpenSession?.(sessionId); };
  let gesture: { x: number; y: number; touch: number; strict: boolean } | null = null;
  const touchStart = (event: GestureResponderEvent) => {
    gesture = null;
    if (panel() || !props.open || event.pointerType !== "touch" || event.touches.length !== 1) return;
    const zone = platform.os === "android" ? 80 : 32;
    if (rtl() ? event.pageX < windowSize().width - zone : event.pageX > zone) return;
    const owner = props.edgeSwipeOwner?.(event, !rtl()) ?? "drawer";
    if (owner !== "content") gesture = { x: event.pageX, y: event.pageY, touch: event.identifier, strict: owner === "content-end" };
  };
  let hearsLift = false;
  const finishSwipe = (by: { x: number; y: number }) => {
    const start = gesture;
    gesture = null;
    if (!start || !props.open) return;
    const dx = by.x * (rtl() ? -1 : 1);
    if (dx >= (start.strict ? 140 : 64) && Math.abs(by.y) <= dx * (start.strict ? 0.4 : 0.7)) props.onClose();
  };
  const touchEnd = (event: GestureResponderEvent) => {
    if (gesture && event.identifier !== gesture.touch) gesture = null;
    if (gesture) finishSwipe({ x: event.pageX - gesture.x, y: event.pageY - gesture.y });
  };
  const body = () => <>
    <View testID={id("header")} class={MOBILE_HEADER_CLASS}>
      <View class="h-9 min-w-0 flex-1 flex-row items-center">
        {tabs().length === 1 ? <View testID={id("single-tab")} class="min-w-0 flex-row items-center gap-2 px-1">
          <View class="shrink-0 text-muted-foreground">{items()[0]?.icon}</View>
          <Text role="header" class={`truncate ${MOBILE_HEADER_TITLE_CLASS}`}>{items()[0]?.label}</Text>
        </View> : panel() || visible() ? <SortableTabsStrip items={items()} activeId={props.tab} label={t("mobile.header.openWorkspaceAria")}
          closeLabel={() => t("mobile.surface.closeAria")} testID={id("tabs")} direction={rtl() ? "rtl" : "ltr"} variant="active-pill"
          onSelect={(next) => { const tab = tabs().find((item) => item === next); if (tab) props.onTabChange(tab); }}
          onReorder={reorder} layoutMode={tabs().length > 5 ? "scrollable" : "fit"} animateActivePill={false}
          inactiveTabsIconOnly={tabs().length > 3} compactPill class="h-full" /> : null}
      </View>
      {props.tab === "status" ? <View testID={id("sections")} role="button" accessibilityLabel={t("chat.workStatus.sections.open")}
        onPress={() => statusSections.set(true)} class={MOBILE_HEADER_BUTTON_CLASS}><Icon name="list-settings" class="size-5" /></View> : null}
      <View testID={id("close")} role="button" accessibilityLabel={t("mobile.surface.closeAria")} onPress={props.onClose}
        class={MOBILE_HEADER_BUTTON_CLASS}><Icon name="close" class="size-5" /></View>
    </View>
    <View class="shrink-0" accessibilityLiveRegion="polite">
      {props.guestCatalogUnavailable ? <Text testID={id("guest-error")} class={`mx-3 mb-2 rounded-lg bg-status-error-background px-3 py-2 ${typography("meta")} text-status-error-text`}>{t("settings.extensions.toast.loadFailed")}</Text> : null}
    </View>
    <View class="min-h-0 flex-1 overflow-hidden">
      {visited().has("status") ? <View class={`h-full${hide("status")}`}><ErrorBoundary>
        {props.renderStatus ? props.renderStatus({
          get visible() { return shown("status"); },
          onLeave: () => props.onClose(),
          get sectionsDialogOpen() { return statusSections(); },
          onSectionsDialogOpenChange: statusSections.set,
        }) : <MobileStatusPane {...props.statusProps} visible={shown("status")} onLeave={props.onClose} sectionsDialogOpen={statusSections()} onSectionsDialogOpenChange={statusSections.set} />}
      </ErrorBoundary></View> : null}
      {visited().has("changes") ? <Each of={[changeKey()]} key={(value) => value}>{() => <View class={`h-full${hide("changes")}`}><ErrorBoundary>
        {props.renderChanges ? props.renderChanges({
          get rootDirectory() { return props.directory ?? undefined; },
          get visible() { return shown("changes"); },
          get closing() { return props.closing; },
          get initialDiff() { return props.pendingChangesDiff; },
          get initialCommit() { return props.pendingChangesCommit; },
          onNavigatedToChat: props.onClose,
        }) : <MobileChangesSurface {...props.changesProps} visible={shown("changes")} closing={props.closing} initialDiff={props.pendingChangesDiff}
          initialCommit={props.pendingChangesCommit} onNavigatedToChat={props.onClose} />}
      </ErrorBoundary></View>}</Each> : null}
      {visited().has("files") ? <View class={`h-full${hide("files")}`}><ErrorBoundary>
        <PageRoot surface="files">{() => <MobileFilesSurface {...props.filesProps}
          draftSpace={props.filesProps?.draftSpace}
          effectiveDirectory={props.filesProps?.effectiveDirectory === undefined ? props.directory : props.filesProps.effectiveDirectory}
          visible={shown("files")} />}</PageRoot>
      </ErrorBoundary></View> : null}
      {visited().has("terminal") ? <View class={`h-full${hide("terminal")}`}><ErrorBoundary>
        {props.renderTerminal ? props.renderTerminal(() => shown("terminal")) : <TerminalView {...props.terminalProps} visible={shown("terminal")} />}
      </ErrorBoundary></View> : null}
      {browserPreviewAvailable && visited().has("preview") ? <View class={`relative h-full min-h-0 overflow-hidden${hide("preview")}`}><ErrorBoundary>
        <PauseClock paused={!shown("preview")}><MobileBrowserSurface {...props.browserProps} visible={shown("preview")} registerBackHandler={props.registerPreviewBackHandler} /></PauseClock>
      </ErrorBoundary></View> : null}
      {visited().has("notes") ? <View class={`h-full${hide("notes")}`}><ErrorBoundary>
        <ProjectContextPanel {...props.notesProps} visible={shown("notes")} onActionComplete={props.onClose} onOpenPlan={props.onOpenPlan} />
      </ErrorBoundary></View> : null}
      {visited().has("pages") ? <Scroll class={`h-full${hide("pages")}`}><ErrorBoundary>
        <SharedPagesList {...props.pagesProps} onOpenReceived={onReceived} onOpenSession={openSession} />
      </ErrorBoundary></Scroll> : null}
      {(panel() ? props.open : visible()) && !props.covered && props.tab === "workflows" ? <View class="h-full"><ErrorBoundary>
        <MobileWorkflowsPanel {...props.workflowsProps} directory={props.directory ?? null} onLeave={props.onClose} />
      </ErrorBoundary></View> : null}
      {(panel() ? props.open : visible()) && !props.covered && props.lead && props.tab === "lead" ? <View class="h-full"><ErrorBoundary>
        <MobileWorkspacePanel>{props.renderLead?.({ directory: () => props.directory ?? null, onLeave: () => props.onClose() })}</MobileWorkspacePanel>
      </ErrorBoundary></View> : null}
      <Each of={(props.guestTabs ?? []).filter((guest) => visited().has(guest.mode))} key={(guest) => `${untracked(runtimeGeneration)}:${guest.mode}`}>{(guest) =>
        <View class={`h-full${hide(guest().mode)}`}><ErrorBoundary>
          <GuestModePane mode={guest().mode} active={shown(guest().mode)} />
        </ErrorBoundary></View>
      }</Each>
    </View>
  </>;

  return () => panel() ? <View testID={id("panel")} class="h-full min-h-0 flex-col bg-background text-foreground">{body()}</View> :
    <Dialog open={visible()} animation="none" testID={id("dialog")} accessibilityLabel={t("mobile.header.openWorkspaceAria")}
      closeOnEscape={false} closeOnBackdropPress={false} onCancel={() => { if (browserBackPressed()) (props.onBrowserBack ?? props.onClose)(); }} class="absolute inset-0">
      <View ref={(view) => { hearsLift = onFingerLift(view, finishSwipe); }} class={`h-full flex-col bg-background text-foreground ${props.open ? "" : "pointer-events-none"}`}
        accessibilityElementsHidden={!props.open} style={{ paddingTop: fullWindowDialogTopInset(insets().top), paddingLeft: insets().left, paddingRight: insets().right,
          paddingBottom: Math.max(insets().bottom, keyboardFrame().height), ...slide.style() }}
        onTouchStartCapture={touchStart} onTouchEndCapture={touchEnd} onTouchCancelCapture={() => { if (!hearsLift) gesture = null; }}>
        {body()}
      </View>
    </Dialog>;
}

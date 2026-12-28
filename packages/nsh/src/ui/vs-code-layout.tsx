import { cleanup, computed, createAnimatedValue, effect, keymap, Overlay, signal, Text, untracked, View } from "nsh";
import type { JSX, ViewRef } from "nsh";
import { Input } from "nsh/base";

import { toContextUsageReading } from "@/components/ui/contextUsageReading";
import type { SessionContextUsage } from "@/stores/types/sessionTypes";

import { direction, t } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { ArchiveAllDropdown } from "./archive-all-dropdown";
import { Button } from "./button";
import { ChatView } from "./chat-view";
import { ContextUsageDisplay } from "./context-usage-display/context-usage-display";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { edgePress } from "./edge-press";
import { ErrorBoundary } from "./error-boundary/error-boundary";
import { Icon } from "./icon";
import type { IconName } from "./icons";
import { RunOverview } from "./run-overview";
import { SessionDialogs } from "./session-dialogs";
import { SessionSidebar } from "./session-sidebar";
import { SessionsTabTitle } from "./sessions-tab-title";
import { SessionSwitcherDropdown } from "./session-switcher-dropdown";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";
import { registerWorkStatusToggle } from "./work-status-toggles";

type Page = "sessions" | "chat";
type Session = { id: string; title?: string | null };
type WorkStatus = { enabled: boolean; fits: boolean; overlayOpen: boolean; reserved: boolean };
export type VSCodeInitialTarget =
  | { type: "session"; id: string; globalDirectory?: string | null; localDirectory?: string | null }
  | { type: "draft"; directory: string | null; folder?: string; lead?: boolean; workDraftId?: string; parallel?: boolean };
export type VSCodeLayoutProps = {
  mode?: "sidebar" | "editor";
  sessionsOnly?: boolean;
  initialWidth?: number;
  navigation?: { page: Page; id: number };
  testID?: string;
  ready?: boolean;
  target?: VSCodeInitialTarget;
  session?: Session | null;
  draftOpen?: boolean;
  syncingMessages?: boolean;
  activeWork?: boolean;
  projectId?: string | null;
  sidebarOpen?: boolean;
  sidebarWidth?: number;
  archivedVisible?: boolean;
  overviewKey?: string | null;
  workStatus?: WorkStatus;
  workStatusPanel?: JSX.Element;
  animationMs?: number;
  contextUsage?: SessionContextUsage | null;
  contextResolved?: boolean;
  cost?: number | null;
  renameShortcut?: string | null;
  selectInitialSession?: (id: string, directory: string) => void;
  openInitialDraft?: (draft: Extract<VSCodeInitialTarget, { type: "draft" }>) => void;
  publishActiveSession?: (id: string | null, title: string | null) => void;
  setEditorTitle?: (id: string, title: string) => void;
  onSidebarChange?: (open: boolean) => void;
  onSidebarWidthChange?: (width: number) => void;
  onToggleArchived?: () => void;
  archiveIds?: readonly string[];
  archiveSessions?: (ids: string[]) => Promise<{ archivedIds: readonly string[]; failedIds: readonly string[] }>;
  onOverviewDismiss?: () => void;
  onChatCovered?: (covered: boolean) => void;
  onWorkStatusEnabled?: (enabled: boolean) => void;
  onWorkStatusOverlayOpen?: (open: boolean) => void;
  renameSession?: (id: string, title: string) => Promise<void>;
  describeRenameError?: (error: Error) => string;
};

const TOOL = "h-7 w-7 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";
const SIDEBAR_DEFAULT = 280;
const WIDTH_MIN = 196;
const WIDTH_MAX = 520;
const WIDE = 800;
const PANEL_SIZE = 310;
const DEFAULT_STATUS = { enabled: false, fits: true, overlayOpen: false, reserved: false };
const textClass = "text-[14px] leading-5 font-medium";
const clampWidth = (value: number) => Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, value));
const part = (id: string | undefined, tag: string) => id ? `${id}-${tag}` : undefined;

function contextStrings(): Parameters<typeof ContextUsageDisplay>[0]["strings"] {
  return {
    label: t("contextUsage.aria.label"),
    title: t("contextUsage.mobile.title"),
    close: t("gitView.common.close"),
    compacted: t("contextUsage.compacted.description"),
    field: (name) => t(`contextUsage.mobile.${name}`),
    tooltip: (name, value) => {
      if (name === "cost") return t("contextUsage.tooltip.cost", { cost: value });
      if (name === "usage") return `${t("contextUsage.mobile.usage")}: ${value}`;
      return t(`contextUsage.tooltip.${name}`, { tokens: value });
    },
    money: (value) => {
      const digits = value > 0 && value < 0.01 ? 4 : 2;
      return new NumberFormat(undefined, { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
    },
  };
}

function bindRename(shortcut: string, run: () => void) {
  const [first, ...rest] = shortcut.trim().split(/\s+/);
  if (!first) return;
  if (!rest.length) return keymap.bind(first, run, { when: "always" });
  let removeNext: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = () => {
    clearTimeout(timer);
    removeNext?.();
    removeNext = undefined;
  };
  const arm = (index: number) => {
    clear();
    if (index >= rest.length) { run(); return; }
    removeNext = keymap.bind(rest[index], () => arm(index + 1), { when: "always" });
    timer = setTimeout(clear, 3000);
  };
  const removeFirst = keymap.bind(first, () => arm(0), { when: "always" });
  return () => { clear(); removeFirst(); };
}

function HeaderButton(props: { id?: string; label: string; tooltip?: string; icon: IconName; size?: 4 | 5; pressed?: boolean; class?: string; viewRef?: (node: ViewRef) => void; onPress?: () => void }) {
  const button = <TooltipPressable ref={props.viewRef} testID={props.id} role="button" focusable accessibilityLabel={props.label}
    accessibilityState={props.pressed === undefined ? undefined : { pressed: props.pressed }} class={`${TOOL} ${props.class ?? ""}`} onPress={props.onPress}
  ><Icon name={props.icon} class={props.size === 4 ? "size-4" : "size-5"} /></TooltipPressable>;
  return () => props.tooltip ? <Tooltip content={props.tooltip}>{button}</Tooltip> : button;
}

function Header(props: { layout: VSCodeLayoutProps; title: string; chat?: boolean; hidden?: boolean; compact?: boolean; expanded?: boolean; toggleSidebar?: () => void; back?: () => void; archiveAll?: () => void }) {
  const draft = signal<{ id: string; title: string; value: string } | null>(null);
  const form = signal<ViewRef | null>(null);
  const menuOpen = signal(false);
  const composing = signal(false);
  const stableContext = signal<SessionContextUsage | null>(null);
  let queuedRename = false;
  let lastSessionId: string | undefined;
  const id = (name: string) => part(props.layout.testID, name);
  const cancel = () => { draft.set(null); composing.set(false); };
  const save = (value?: string) => {
    const editing = draft();
    cancel();
    if (!editing || editing.id !== props.layout.session?.id) return;
    const title = (value ?? editing.value).trim();
    if (!title || title === editing.title) return;
    const layout = props.layout;
    void layout.renameSession?.(editing.id, title).catch((error) => {
      const detail = error instanceof Error ? error : new Error(String(error));
      toast.error(t("sessions.sidebar.session.rename.error", { detail: layout.describeRenameError?.(detail) ?? detail.message }));
    });
  };
  const rename = () => {
    const session = props.layout.session;
    if (!session || props.hidden || !props.chat) return;
    const value = session.title?.trim() || props.title;
    draft.set({ id: session.id, title: session.title?.trim() ?? "", value });
  };
  effect(() => {
    const sessionId = props.layout.session?.id;
    if (sessionId === lastSessionId) return;
    lastSessionId = sessionId;
    untracked(() => {
      if (draft()?.id !== sessionId) cancel();
      queuedRename = false;
      menuOpen.set(false);
    });
  });
  effect(() => {
    const layout = props.layout;
    const shortcut = layout.renameShortcut === undefined ? "mod+k r" : layout.renameShortcut;
    if (shortcut && props.chat && !props.hidden && layout.session?.id) return bindRename(shortcut, rename);
  });
  effect(() => {
    const usage = props.layout.contextUsage;
    if (!props.layout.session || props.layout.contextResolved) stableContext.set(usage ?? null);
    else if (usage) stableContext.set(usage);
  });
  const renaming = computed(() => {
    const entry = draft();
    return entry !== null && entry.id === props.layout.session?.id;
  });
  effect(() => {
    if (renaming() && !composing() && !props.hidden) return keymap.bind({ escape: cancel }, { when: "always", forFocus: true, overFocused: true });
  });
  return () => {
    const layout = props.layout;
    const status = layout.workStatus ?? DEFAULT_STATUS;
    const overlay = status.enabled && !status.fits;
    const workActive = overlay ? status.overlayOpen : status.enabled;
    const workLabel = t(workActive ? "header.workStatusPanel.hide" : overlay ? "header.workStatusPanel.showOverlay" : "header.workStatusPanel.show");
    const sidebarLabel = t(layout.sidebarOpen === false ? "vscodeLayout.actions.showSessionsAria" : "vscodeLayout.actions.hideSessionsAria");
    const archiveLabel = t("sessions.sidebar.header.displayMode.showArchived");
    const usage = stableContext();
    return <View testID={id(props.chat ? "chat-header" : "sessions-header")} class={`shrink-0 flex-row items-center gap-1.5 bg-background py-1 ps-3 pe-2 ${props.chat ? "border-b border-border" : ""}`}>
      {props.compact ? <HeaderButton id={id("back")} label={t("vscodeLayout.actions.backToSessionsAria")} icon="arrow-left" onPress={props.back} /> : null}
      {props.expanded ? <HeaderButton id={id("toggle-sidebar")} label={sidebarLabel} tooltip={sidebarLabel} icon="panel-left" size={4}
        pressed={layout.sidebarOpen !== false} class="-ms-1 rounded-md transition-colors hover:bg-interactive-hover/60" onPress={props.toggleSidebar}
      /> : null}
      {renaming() ? <>
        <View testID={id("rename-form")} ref={form.set} class="min-w-0 flex-1 flex-row items-center gap-2 px-1">
          <Input testID={id("rename-field")} value={draft()?.value ?? ""} selectTextOnFocus autoFocus submitBehavior="submit"
            placeholder={t("sessions.sidebar.session.menu.rename")} accessibilityLabel={t("sessions.sidebar.session.menu.rename")}
            onChange={({ value }) => { const entry = draft(); if (entry) draft.set({ ...entry, value }); }} onSubmit={({ text }) => { if (!composing()) save(text); }}
            onCompositionChange={({ composing: active }) => composing.set(active)}
            class={`min-w-0 flex-1 bg-transparent ${textClass} placeholder:text-muted-foreground`}
          />
          <HeaderButton id={id("rename-save")} icon="check" size={4} label={t("sessions.sidebar.session.rename.save")} tooltip={t("sessions.sidebar.session.rename.save")} class="size-4" onPress={() => save()} />
          <HeaderButton id={id("rename-cancel")} icon="close" size={4} label={t("sessions.sidebar.session.rename.cancel")} tooltip={t("sessions.sidebar.session.rename.cancel")} class="size-4" onPress={cancel} />
        </View>
        {form() ? <Overlay anchor={form()} onPressOutside={() => save()}><View class="size-0" accessible={false} /></Overlay> : null}
      </> : props.chat ? <>
        <SessionSwitcherDropdown variant="compact" scopeProjectId={layout.projectId ?? null}>
          <View testID={id("switcher")} role="button" accessibilityLabel={t("sessions.switcher.openAria")}
            class="-my-0.5 min-w-0 max-w-full flex-row items-center rounded-md px-1 py-0.5 transition-colors hover:bg-interactive-hover/60 focus-visible:bg-interactive-hover/60"
          ><Text class={`${textClass} truncate`}>{props.title}</Text></View>
        </SessionSwitcherDropdown>
        {layout.session ? <DropdownMenu open={menuOpen()} onOpenChange={(open) => {
          menuOpen.set(open);
          if (!open && queuedRename) { queuedRename = false; queueMicrotask(rename); }
        }} align="start" trigger={<Button testID={id("actions")} variant="ghost" size="xs" class="w-6 px-0 text-muted-foreground hover:bg-transparent hover:text-foreground"
          accessibilityLabel={t("header.sessionActions.openAria")}><Icon name="more" class="size-4" /></Button>}
        ><DropdownMenuItem testID={id("rename-action")} icon="pencil-ai" label={t("sessions.sidebar.session.menu.rename")} onSelect={() => { queuedRename = true; }} /></DropdownMenu> : null}
      </> : <SessionsTabTitle title={props.title} />}
      {!renaming() ? <View class="min-w-0 flex-1" /> : null}
      {props.archiveAll || props.expanded ? <HeaderButton id={id("archived")} label={archiveLabel} tooltip={archiveLabel} icon="archive-stack"
        pressed={layout.archivedVisible === true} class={`size-8 p-2 ${layout.archivedVisible ? "text-primary" : ""}`} onPress={layout.onToggleArchived}
      /> : null}
      {props.archiveAll ? <ArchiveAllDropdown onArchiveAll={props.archiveAll} /> : null}
      {props.chat ? <HeaderButton id={id("work-toggle")} label={t("header.workStatusPanel.toggleAria")} tooltip={workLabel} icon="panel-card" size={4} pressed={workActive}
        class={`rounded-md ${workActive ? "bg-interactive-selection text-interactive-selection-foreground" : "hover:bg-interactive-hover/60"}`}
        viewRef={registerWorkStatusToggle} onPress={() => overlay ? layout.onWorkStatusOverlayOpen?.(!status.overlayOpen) : layout.onWorkStatusEnabled?.(!status.enabled)}
      /> : null}
      {props.chat && usage ? <ContextUsageDisplay reading={toContextUsageReading(usage)} contextLimit={usage.contextLimit} outputLimit={usage.outputLimit ?? 0}
        cost={(layout.cost ?? 0) > 0 ? layout.cost : null} class="h-9 shrink-0 ps-1 pe-1" valueClass="font-semibold leading-none"
        hideIcon showPercentIcon percentIconClass="size-[1.125rem]" strings={contextStrings()}
      /> : null}
    </View>;
  };
}

function SidebarPane(props: { width: number; id?: string; onSize?: (width: number) => void }) {
  const resize = createAnimatedValue(0);
  const widthDraft = signal<number | null>(null);
  let pending: ReturnType<typeof setInterval> | undefined;
  let latest = 0;
  let start = 0;
  let generation = 0;
  const nextWidth = (x: number) => clampWidth(start + x * (direction() === "rtl" ? -1 : 1));
  const finish = (width = latest) => {
    if (pending === undefined) return;
    generation += 1;
    clearInterval(pending);
    pending = undefined;
    if (width !== props.width) props.onSize?.(width);
    widthDraft.set(null);
  };
  cleanup(finish);
  return <View testID={part(props.id, "sidebar-pane")} class="relative h-full shrink-0 overflow-hidden border-e border-border" style={{ width: widthDraft() ?? props.width }}>
    <SessionSidebar mobileVariant allowReselect hideDirectoryControls />
    <View {...edgePress} testID={part(props.id, "resize")} role="adjustable" accessibilityLabel={t("vscodeLayout.actions.resizeSessionsSidebarAria")}
      accessibilityValue={{ now: widthDraft() ?? props.width, min: WIDTH_MIN, max: WIDTH_MAX }} pan={{ x: resize }}
      onPanStart={() => {
        finish();
        const token = ++generation;
        start = props.width;
        latest = start;
        resize.set(0);
        widthDraft.set(start);
        pending = setInterval(() => {
          void resize.getValue().then((x) => {
            if (token !== generation) return;
            latest = nextWidth(x);
            widthDraft.set(latest);
          });
        }, 16);
      }} onPanEnd={({ translation, cancelled }) => finish(cancelled ? latest : nextWidth(translation.x))}
      class={`absolute inset-y-0 end-0 z-20 w-[3px] transition-colors hover:bg-interactive-border/80 ${widthDraft() !== null ? "bg-interactive-border" : ""}`}
      style={{ cursor: "col-resize" }}
    />
  </View>;
}

export function VSCodeLayout(props: VSCodeLayoutProps) {
  const width = signal(props.initialWidth ?? 0);
  const page = signal<Page>(props.draftOpen ? "chat" : "sessions");
  const sidebar = signal(props.sidebarOpen !== false);
  let previousSession: string | undefined;
  let handledNavigation: number | undefined;
  let initialApplied = false;
  effect(() => {
    const id = props.session?.id;
    const nav = props.navigation;
    if (id && previousSession !== id) {
      page.set("chat");
      if (previousSession !== undefined) untracked(() => props.onOverviewDismiss?.());
    }
    previousSession = id;
    if (nav && handledNavigation !== nav.id) { handledNavigation = nav.id; page.set(nav.page); }
    if (props.overviewKey) page.set("chat");
  });
  effect(() => {
    if (props.sidebarOpen !== undefined) sidebar.set(props.sidebarOpen);
  });
  effect(() => {
    if (props.mode !== "editor" && !props.sessionsOnly && width() >= WIDE && page() === "sessions") page.set("chat");
  });
  effect(() => {
    if (props.mode === "editor" || page() !== "chat" || props.session?.id || props.draftOpen || props.syncingMessages || props.activeWork) return;
    if (!props.sessionsOnly && width() >= WIDE) return;
    const timer = setTimeout(() => page.set("sessions"), 900);
    return () => clearTimeout(timer);
  });
  effect(() => {
    const target = props.target;
    if (props.mode !== "editor" || !props.ready || initialApplied || !target) return;
    if (target.type === "session") {
      const directory = target.globalDirectory ?? target.localDirectory;
      if (!directory || !props.selectInitialSession) return;
      initialApplied = true;
      untracked(() => props.selectInitialSession?.(target.id, directory));
    } else if (props.openInitialDraft) {
      initialApplied = true;
      untracked(() => props.openInitialDraft?.(target));
    }
  });
  const sessionTitle = () => props.session ? props.session.title || t("vscodeLayout.title.sessionFallback") : null;
  effect(() => {
    const id = props.session?.id ?? null;
    const title = sessionTitle();
    if (!props.sessionsOnly) untracked(() => props.publishActiveSession?.(id, title));
    if (id && title && props.mode === "editor") untracked(() => props.setEditorTitle?.(id, title));
  });
  effect(() => {
    const covered = Boolean(props.overviewKey);
    untracked(() => props.onChatCovered?.(covered));
  });
  cleanup(() => props.onChatCovered?.(false));
  const archiveAll = async () => {
    const ids = props.archiveIds;
    if (!ids?.length || !props.archiveSessions) return;
    const { archivedIds, failedIds } = await props.archiveSessions([...ids]);
    if (archivedIds.length) toast.success(t("vscodeLayout.actions.archiveAllSuccess", { count: archivedIds.length }));
    if (failedIds.length) toast.error(t("vscodeLayout.actions.archiveAllError", { count: failedIds.length }));
  };
  return () => {
    const editor = props.mode === "editor";
    const only = !editor && props.sessionsOnly === true;
    const expanded = !editor && !only && width() >= WIDE;
    const compact = !editor && !only && !expanded;
    const sessionsShown = only || (compact && page() === "sessions");
    const overview = Boolean(props.overviewKey);
    const title = sessionTitle() || t(!editor && props.draftOpen ? "vscodeLayout.title.newSession" : "vscodeLayout.title.chat");
    const headerLayout = { ...props, sidebarOpen: sidebar() };
    return <View testID={props.testID} class="h-full w-full bg-background text-foreground" onLayout={({ bounds }) => { if (bounds.size.width > 0) width.set(bounds.size.width); }}>
      {sessionsShown ? <View class="h-full">
        <Header layout={headerLayout} title={t("vscodeLayout.title.sessions")} archiveAll={() => void archiveAll()} />
        <View class="min-h-0 flex-1 overflow-hidden"><SessionSidebar mobileVariant allowReselect hideDirectoryControls
          onSessionSelected={only ? undefined : () => page.set("chat")} /></View>
      </View> : null}
      {!only ? <View class={`h-full ${expanded ? "flex-row" : ""} ${sessionsShown ? "hidden" : ""}`} accessibilityElementsHidden={sessionsShown}>
        {expanded && sidebar() ? <SidebarPane id={props.testID} width={clampWidth(props.sidebarWidth ?? SIDEBAR_DEFAULT)} onSize={props.onSidebarWidthChange} /> : null}
        <View class="min-w-0 flex-1">
          <Header layout={headerLayout} title={title} chat expanded={expanded} compact={compact} hidden={sessionsShown}
            toggleSidebar={() => { const open = !sidebar(); sidebar.set(open); props.onSidebarChange?.(open); }}
            back={() => { props.onOverviewDismiss?.(); page.set("sessions"); }}
          />
          <View class="relative min-h-0 flex-1 flex-row overflow-hidden">
            <View class="relative min-w-0 flex-1 overflow-hidden">
              <ErrorBoundary><ChatView active={!sessionsShown && !overview && (editor || page() === "chat")} /></ErrorBoundary>
              <ErrorBoundary><RunOverview /></ErrorBoundary>
            </View>
            <View testID={part(props.testID, "work-status")} class="relative h-full shrink-0 overflow-hidden motion-reduce:transition-none"
              style={{ width: props.workStatus?.reserved && !overview ? PANEL_SIZE : 0, transitionProperty: "width", transitionDuration: props.animationMs ?? 0, transitionTimingFunction: "cubic-bezier(0.4, 0, 0.2, 1)" }}>
              <View class="absolute inset-y-0 end-0 flex-row" style={{ visibility: overview ? "hidden" : "visible" }}>{props.workStatusPanel}</View>
            </View>
          </View>
        </View>
      </View> : null}
      <SessionDialogs />
    </View>;
  };
}

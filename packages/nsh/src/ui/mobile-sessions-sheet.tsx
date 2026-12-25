import { cleanup, computed, createMotion, effect, keyboardFrame, PanResponder, platform, safeAreaInsets, Scroll, signal, Text, untracked, View, windowSize } from "nsh";
import type { GestureResponderEvent, JSX } from "nsh";
import { Dialog } from "nsh/base";
import type { ContentSearchStatus } from "@/hooks/useConversationSearch";
import { useOnMachineCheckoutReveal } from "@/hooks/useMachineCheckoutNavigation";
import { normalizePath } from "@/lib/pathNormalization";
import type { SearchScope } from "@/lib/search/omniQuery";
import type { ProjectSortOrder } from "@/stores/useSessionDisplayStore";
import type { WorktreeMetadata } from "@/types/worktree";

import { direction, t } from "../lib/i18n";
import { useHook } from "../state/hooks/use-hook";
import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { Button } from "./button";
import { DirectoryExplorerDialog } from "./directory-explorer-dialog";
import { DropdownMenu, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from "./dropdown-menu/dropdown-menu";
import { GuestIcon } from "./guest-rail-icon";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { liveProps } from "./live-props";
import { MobileDeleteWorktreeDialog } from "./mobile-delete-worktree-dialog";
import { fullWindowDialogTopInset, MOBILE_HEADER_BUTTON_CLASS, MOBILE_HEADER_CLASS } from "./mobile-header/mobile-header";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { MobileProjectEditSurface } from "./mobile-project-edit-surface";
import { MobileProjectIcon } from "./mobile-project-icon";
import { MobileRowDisplayItems } from "./mobile-row-display-items";
import { MobileSessionList } from "./mobile-session-list";
import { MobileSheetRow } from "./mobile-sheet-list/mobile-sheet-list";
import { NewWorktreeDialog } from "./new-worktree-dialog";
import { SearchInMenu } from "./search-in-menu";
import { SearchStatusMark } from "./search-status-mark";
import { SessionSearchInput } from "./session-search-input";
import { SessionSidebar } from "./session-sidebar";
import { Tooltip } from "./tooltip";
import { bindEscapeWithHint } from "./tooltip-escape";
import { typography } from "./typography";

type Project = { id: string; path: string; label: string; icon?: string | null; color?: string | null; iconImage?: { mime: string; updatedAt: number; source: "custom" | "auto" } | null; iconBackground?: string | null };
type Footer = {
  instanceLabel: string | null;
  onOpenInstances?: () => void;
  onOpenSettings: () => void;
  onOpenScheduled: () => void;
  onOpenArchive: () => void;
  onOpenUsage: () => void;
  onOpenOverview?: () => void;
  onOpenSourceBoard: () => void;
  onOpenUpdate?: () => void;
};
type Settings = {
  sort: ProjectSortOrder;
  grouping: "project" | "time";
  showPinned: boolean;
  showWork: boolean;
  keepPinned: boolean;
  keepWork: boolean;
};
type DeleteTarget = { project: { id: string; path: string }; worktree: WorktreeMetadata };

export type MobileSessionsSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  variant?: "drawer" | "sidebar";
  footer?: Footer;
  projects?: readonly Project[];
  manualProjects?: readonly Project[];
  reorderProjects?: (from: number, to: number) => void;
  hasChats?: boolean;
  hasMachineProjects?: boolean;
  attentionFocus?: string | null;
  clearAttentionFocus?: () => void;
  settings?: Settings;
  setSettings?: (patch: Partial<Settings>) => void;
  sessionWorkEnabled?: boolean;
  customSections?: readonly { id: string; name: string; hidden: boolean }[];
  setSectionHidden?: (id: string, hidden: boolean) => void;
  canMarkAllRead?: boolean;
  markAllRead?: () => void;
  guestPages?: readonly { id: string; label: string; icon: Parameters<typeof GuestIcon>[0]["icon"]; iconSrc?: string }[];
  onOpenGuestPage?: (id: string) => void;
  settingsShortcut?: string;
  searchFailure?: string | null;
  searchScopes?: readonly SearchScope[];
  onSearchQueryChange?: (query: string, scope: SearchScope) => void;
  subscribeDirectoryRequest?: (open: () => void) => () => void;
  onListActive?: () => void;
  resetMobileRows?: () => void;
  closeRevealedRow?: () => boolean;
  isComposing?: () => boolean;
  edgeSwipeOwner?: (touch: GestureResponderEvent, fromLeft: boolean) => "content" | "content-end" | "drawer";
  openNewSessionDraft?: (options?: { selectedProjectId?: string | null; directoryOverride?: string; preserveDirectoryOverride?: boolean }) => void;
  sidebarProps?: Omit<Parameters<typeof SessionSidebar>[0], "mobileVariant" | "isVisible" | "phone">;
  listProps?: Omit<Parameters<typeof MobileSessionList>[0], "model" | "view" | "actions" | "closeSidebar" | "openId">;
  directoryProps?: Omit<Parameters<typeof DirectoryExplorerDialog>[0], "open" | "onOpenChange">;
  worktreeProps?: Omit<Parameters<typeof NewWorktreeDialog>[0], "open" | "onOpenChange" | "project" | "onWorktreeCreated">;
  renderProjectPicker?: (props: Parameters<typeof DirectoryExplorerDialog>[0]) => JSX.Element;
  renderWorktreeDialog?: (props: Parameters<typeof NewWorktreeDialog>[0]) => JSX.Element;
  renderProjectEdit?: (project: Project, onClose: () => void) => JSX.Element;
  editProps?: Omit<Parameters<typeof MobileProjectEditSurface>[0], "open" | "project" | "onClose">;
  deleteProps?: Omit<Parameters<typeof MobileDeleteWorktreeDialog>[0], "open" | "project" | "worktree" | "onClose">;
  renderDeleteWorktree?: (target: DeleteTarget, onClose: () => void) => JSX.Element;
  rowDisplayProps?: Parameters<typeof MobileRowDisplayItems>[0];
  registerRowActions?: (actions: { edit: (id: string) => void; newWorktree: (id: string) => void; deleteWorktree: (target: DeleteTarget) => void }) => () => void;
  direction?: "ltr" | "rtl";
  testID?: string;
};

const sortOptions = [
  ["manual", "sessions.sidebar.header.projectSort.manual"], ["a-z", "sessions.sidebar.header.projectSort.aToZ"],
  ["z-a", "sessions.sidebar.header.projectSort.zToA"], ["date-added", "sessions.sidebar.header.projectSort.dateAdded"],
  ["recent", "sessions.sidebar.header.projectSort.recent"],
] as const;
const groupingOptions = [["project", "sessions.sidebar.header.listGrouping.project"], ["time", "sessions.sidebar.header.listGrouping.time"]] as const;
const idle: ContentSearchStatus = { kind: "idle" };
const defaults: Settings = { sort: "manual", grouping: "project", showPinned: true, showWork: true, keepPinned: false, keepWork: false };
const menuItem = "min-h-10 items-center justify-between";
const duration = 320;
const easing: [number, number, number, number] = [0.22, 1, 0.36, 1];

export function MobileSessionsSheet(props: MobileSessionsSheetProps) {
  const drawer = () => props.variant !== "sidebar";
  const rtl = () => (props.direction ?? direction()) === "rtl";
  const projects = () => props.projects ?? [];
  const manual = () => props.manualProjects ?? projects();
  const settings = () => props.settings ?? defaults;
  const dir = signal(false);
  const newWorktree = signal(false);
  const editProject = signal<string | null>(null);
  const worktreeProject = signal<string | null>(null);
  const deleting = signal<DeleteTarget | null>(null);
  const sort = signal(false);
  const moreOpen = signal(false);
  const query = signal("");
  const scope = signal<SearchScope>("everything");
  const searchOpen = signal(false);
  const status = signal<ContentSearchStatus>(idle);
  const listActive = signal(props.open);
  const openId = signal(0);
  const visible = signal(props.open);
  const insets = safeAreaInsets();
  const offscreen = () => (rtl() ? 1 : -1) * windowSize().width;
  const motion = createMotion({ initial: { translateX: offscreen() } });
  const close = () => props.onOpenChange(false);
  const id = (part: string) => `${props.testID ?? "mobile-sessions"}-${part}`;
  const isEmpty = () => projects().length === 0 && !props.hasMachineProjects && !props.hasChats && !props.attentionFocus;
  const changeQuery = (value: string) => {
    query.set(value);
    if (!value) scope.set("everything");
    else props.clearAttentionFocus?.();
  };
  useHook(() => useOnMachineCheckoutReveal(() => changeQuery("")));
  const toggleSearch = () => {
    if (searchOpen()) changeQuery("");
    searchOpen.set(!searchOpen());
  };
  const setWorktree = (value: boolean) => {
    newWorktree.set(value);
    if (!value) worktreeProject.set(null);
  };
  const openNewWorktree = (key: string) => { worktreeProject.set(key); newWorktree.set(true); };
  const rowActions = props.registerRowActions?.({
    edit: editProject.set,
    newWorktree: openNewWorktree,
    deleteWorktree: deleting.set,
  });
  if (rowActions) cleanup(rowActions);
  const unsubscribeDirectory = props.subscribeDirectoryRequest?.(() => dir.set(true));
  if (unsubscribeDirectory) cleanup(unsubscribeDirectory);
  let generation = 0;
  effect(() => {
    if (props.open) {
      const timer = setTimeout(() => listActive.set(true), 48);
      return () => clearTimeout(timer);
    }
    listActive.set(false);
    moreOpen.set(false);
  });
  effect(() => {
    if (listActive()) { openId.set(++generation); props.onListActive?.(); }
    else {
      changeQuery("");
      searchOpen.set(false);
      sort.set(false);
      editProject.set(null);
      props.resetMobileRows?.();
    }
  });
  effect(() => {
    if (!props.attentionFocus) return;
    changeQuery("");
    searchOpen.set(false);
    sort.set(false);
  });
  effect(() => {
    if (!drawer()) return;
    const edge = offscreen();
    if (props.open) {
      visible.set(true);
      void motion.play({ delay: 16, duration, easing, keyframes: { translateX: [edge, 0] } });
      return;
    }
    void motion.play({ duration, easing, keyframes: { translateX: [0, edge] } });
    const timer = setTimeout(() => visible.set(false), duration + 40);
    return () => clearTimeout(timer);
  });
  effect(() => {
    if (!drawer() || !props.open) return;
    return bindEscapeWithHint(() => { if (!moreOpen() && !props.isComposing?.()) close(); }, { when: "always", passThrough: true });
  });

  let edgeStart: { id: number; x: number; y: number; strict: boolean } | null = null;
  const beginEdge = (event: GestureResponderEvent) => {
    edgeStart = null;
    if (!props.open || event.pointerType !== "touch" || event.touches.length !== 1) return;
    const zone = platform.os === "android" ? 80 : 32;
    if (rtl() ? event.pageX > zone : event.pageX < windowSize().width - zone) return;
    const owner = props.edgeSwipeOwner?.(event, rtl()) ?? "drawer";
    if (owner !== "content") edgeStart = { id: event.identifier, x: event.pageX, y: event.pageY, strict: owner === "content-end" };
  };
  const finishEdge = (event: GestureResponderEvent) => {
    const start = edgeStart;
    edgeStart = null;
    if (!props.open || !start || start.id !== event.identifier) return;
    const dx = (event.pageX - start.x) * (rtl() ? 1 : -1);
    if (dx >= (start.strict ? 140 : 64) && Math.abs(event.pageY - start.y) <= dx * (start.strict ? 0.4 : 0.7) && !props.closeRevealedRow?.()) close();
  };
  const dragging = signal<{ id: string; start: number; at: number; offset: number } | null>(null);
  const clamp = (at: number) => Math.max(0, Math.min(manual().length - 1, at));
  const startDrag = (key: string) => {
    const at = manual().findIndex((entry) => entry.id === key);
    if (at >= 0) dragging.set({ id: key, start: at, at, offset: 0 });
  };
  const moveDrag = (delta: number, offset: number) => {
    const current = dragging();
    if (current) dragging.set({ ...current, at: clamp(current.start + delta), offset });
  };
  const finishDrag = () => {
    const current = dragging();
    dragging.set(null);
    if (!current || current.at === current.start) return;
    const to = manual()[current.at];
    const fromIndex = projects().findIndex((entry) => entry.id === current.id);
    const toIndex = projects().findIndex((entry) => entry.id === to?.id);
    if (fromIndex >= 0 && toIndex >= 0) props.reorderProjects?.(fromIndex, toIndex);
  };
  function ReorderRow(row: { project: Project }) {
    const key = () => row.project.id;
    const active = () => dragging()?.id === key();
    const pan = PanResponder.create({
      onMoveShouldSetPanResponder: (_event, move) => Math.abs(move.dy) >= 8 && Math.abs(move.dy) > Math.abs(move.dx),
      onPanResponderGrant: () => startDrag(key()),
      onPanResponderMove: (_event, move) => moveDrag(Math.round(move.dy / 56), move.dy),
      onPanResponderRelease: finishDrag,
      onPanResponderTerminate: () => dragging.set(null),
    });
    const shift = () => {
      const current = dragging();
      if (!current) return 0;
      if (active()) return current.offset;
      const at = manual().findIndex((entry) => entry.id === key());
      if (current.start < at && at <= current.at) return -56;
      if (current.at <= at && at < current.start) return 56;
      return 0;
    };
    return <View class={`h-[50px] flex-row items-center gap-1 rounded-2xl border border-edge bg-surface-elevated p-1.5 ${active() ? "z-10 shadow-lg" : ""} transition-colors`}
      style={{ transform: [{ translateY: shift() }] }}>
      <View {...pan.panHandlers} testID={id(`drag-${key()}`)} role="button" accessibilityLabel={t("mobile.sessions.dragHandleAria", { label: row.project.label })}
        accessibilityState={{ pressed: active() }} class="size-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        focusable onBlur={() => { if (active()) dragging.set(null); }}
        captureKeys={active() ? ["Enter", "Space", "ArrowUp", "ArrowDown", "Escape"] : ["Enter", "Space"]}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            if (event.repeat) return;
            if (active()) finishDrag();
            else startDrag(key());
            return;
          }
          const current = dragging();
          if (!current || !active()) return;
          if (event.key === "Escape") dragging.set(null);
          if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            const to = clamp(current.at + (event.key === "ArrowUp" ? -1 : 1));
            moveDrag(to - current.start, (to - current.start) * 56);
          }
        }}><Icon name="drag-move-2" class="size-4" /></View>
      <MobileProjectIcon project={row.project} />
      <Text class={`min-w-0 flex-1 truncate ps-1 ${typography("ui-label")} text-foreground`}>{row.project.label}</Text>
    </View>;
  }
  const setting = (patch: Partial<Settings>) => {
    props.setSettings?.(patch);
    if ((patch.sort && patch.sort !== "manual") || patch.grouping === "time") sort.set(false);
  };
  const chip = (name: string, label: string, icon: IconName, action?: () => void) =>
    <Button testID={id(name)} variant="chip" size="sm" accessibilityLabel={label} onPress={action}><Icon name={icon} class="size-4" /></Button>;
  const choice = (name: string, label: string, checked: boolean, action: () => void) =>
    <DropdownMenuItem testID={id(name)} onSelect={action} class={menuItem} accessibilityLabel={label}>
      <Text class="min-w-0 flex-1 whitespace-normal break-words">{label}</Text>{checked ? <Icon name="check" class="size-4 shrink-0 text-primary-base" /> : null}
    </DropdownMenuItem>;
  // React's footer item puts the label in the row's own flow next to the icon
  // (`flex items-center gap-2` on one span), so the text starts right after the
  // glyph. A single wrapper View is laid out as the row's one block and the
  // native row aligns it to the trailing edge, so icon and label stay siblings.
  const footerItem = (name: string, icon: IconName, label: string, action?: () => void, disabled?: boolean) =>
    <DropdownMenuItem testID={id(name)} class={menuItem} disabled={disabled} accessibilityLabel={label} onSelect={action}>
      <Icon name={icon} class="size-4 shrink-0" />
      <Text class="min-w-0 flex-1 truncate">{label}</Text>
    </DropdownMenuItem>;
  const canOrder = () => !query() && projects().length > 1 && settings().sort === "manual" && settings().grouping === "project";
  const display = () => <DropdownMenu align="end" contentClass="w-64" testID={id("display-menu")} trigger={chip("display", t("sessions.sidebar.header.displayMode.label"), "list-settings")}>
    <DropdownMenuLabel label={t("sessions.sidebar.header.listGrouping.label")} />
    {groupingOptions.map(([value, label]) => choice(`group-${value}`, t(label), settings().grouping === value, () => setting({ grouping: value })))}
    {settings().grouping === "project" ? <>
      <DropdownMenuSeparator /><DropdownMenuLabel label={t("sessions.sidebar.header.actions.sortProjects")} />
      {sortOptions.map(([value, label]) => choice(`sort-${value}`, t(label), settings().sort === value, () => setting({ sort: value })))}
    </> : null}
    <DropdownMenuSeparator />
    {choice("pinned", t("sessions.sidebar.header.displayMode.showPinned"), settings().showPinned, () => setting({ showPinned: !settings().showPinned }))}
    {props.sessionWorkEnabled ? choice("work", t("sessions.sidebar.header.displayMode.showWork"), settings().showWork, () => setting({ showWork: !settings().showWork })) : null}
    {(props.customSections ?? []).map((section) => choice(`section-${section.id}`, section.name, !section.hidden, () => props.setSectionHidden?.(section.id, !section.hidden)))}
    {settings().showPinned ? choice("keep-pinned", t("sessions.sidebar.header.displayMode.keepPinnedInPlace"), settings().keepPinned, () => setting({ keepPinned: !settings().keepPinned })) : null}
    {props.sessionWorkEnabled && settings().showWork ? choice("keep-work", t("sessions.sidebar.header.displayMode.keepWorkInPlace"), settings().keepWork, () => setting({ keepWork: !settings().keepWork })) : null}
    <MobileRowDisplayItems {...(props.rowDisplayProps ?? {})} />
    <DropdownMenuSeparator />
    {canOrder() ? footerItem("reorder", "drag-move-2", t("mobile.sessions.editOrder"), () => sort.set(true)) : null}
    {footerItem("mark-read", "check-double", t("sessions.sidebar.header.actions.markAllRead"), props.markAllRead, !props.canMarkAllRead)}
  </DropdownMenu>;
  const more = (footer: Footer) => {
    const title = t("sessions.sidebar.header.actions.more");
    const select = (onSelect: () => void) => () => { moreOpen.set(false); onSelect(); };
    const page = (key: string, label: string, icon: IconName, onSelect: () => void) => drawer()
      ? <MobileSheetRow testID={id(key)} label={label} accessibilityLabel={label} icon={icon} onPress={select(onSelect)} />
      : <DropdownMenuItem testID={id(key)} class={menuItem} icon={icon} label={label} onSelect={onSelect} />;
    const guest = (entry: NonNullable<MobileSessionsSheetProps["guestPages"]>[number]) => {
      const icon = <GuestIcon icon={entry.icon} iconSrc={entry.iconSrc} class="size-4 shrink-0" />;
      const onSelect = () => props.onOpenGuestPage?.(entry.id);
      return drawer()
        ? <MobileSheetRow testID={id(`guest-${entry.id}`)} label={entry.label} accessibilityLabel={entry.label} leading={icon} onPress={select(onSelect)} />
        : <DropdownMenuItem testID={id(`guest-${entry.id}`)} class={menuItem} onSelect={onSelect}>
            {icon}<Text class="min-w-0 flex-1 truncate">{entry.label}</Text>
          </DropdownMenuItem>;
    };
    const entries = () => <>
      {footer.onOpenOverview ? page("overview", t("overview.title"), "compass-3", footer.onOpenOverview) : null}
      {page("source-board", t("sourceBoard.title"), "git-pull-request", footer.onOpenSourceBoard)}
      {page("scheduled", t("sessions.sidebar.header.actions.scheduledTasks"), "calendar-schedule", footer.onOpenScheduled)}
      {page("archive", t("sessions.sidebar.nav.archive"), "archive", footer.onOpenArchive)}
      {page("usage", t("usageStats.openAction"), "bar-chart", footer.onOpenUsage)}
      {(props.guestPages ?? []).map(guest)}
    </>;
    return drawer() ? <>
      {chip("more", title, "more", () => moreOpen.set(true))}
      <MobileOverlayPanel testID={id("more-menu")} open={props.open && moreOpen()} title={title} pointerOnlyBackdrop
        closeLabel={t("dialog.common.actions.close")} onClose={() => moreOpen.set(false)}>{entries()}</MobileOverlayPanel>
    </> : <DropdownMenu align="end" contentClass="w-56" testID={id("more-menu")} trigger={chip("more", title, "more")}>{entries()}</DropdownMenu>;
  };
  // A refreshed footer descriptor must not replace a button during a press.
  const hasFooter = computed(() => Boolean(props.footer));
  const showInstances = computed(() => Boolean(props.footer?.instanceLabel && props.footer.onOpenInstances));
  const showUpdate = computed(() => Boolean(props.footer?.onOpenUpdate));
  const footerRow = () => <View testID={id("footer")} class="shrink-0 flex-row items-center justify-between gap-2 border-t border-edge bg-background px-3 pt-1.5" style={{ paddingBottom: 6 + insets().bottom }}>
    <View class="min-w-0 flex-row items-center">
      {showInstances() ? <Button testID={id("instances")} variant="info" size="lg" class="min-w-0 shrink justify-start" accessibilityLabel={t("mobile.menu.instances")} onPress={() => props.footer?.onOpenInstances?.()}>
        <Icon name="server" class="size-[18px]" /><Text class="min-w-0 truncate">{props.footer?.instanceLabel}</Text>
      </Button> : null}
    </View>
    <View class="shrink-0 flex-row items-center gap-1">
      {showUpdate() ? <Button testID={id("update")} variant="chip" size="lg" class="relative w-10 px-0" accessibilityLabel={t("mobile.menu.update")} onPress={() => props.footer?.onOpenUpdate?.()}>
        <Icon name="download" class="size-5" /><View accessibilityElementsHidden class="absolute inset-e-2 top-2 size-2 rounded-full bg-primary-base" />
      </Button> : null}
      <Tooltip side="top" content={<TooltipLabelWithShortcut label={t("mobile.menu.settings")} shortcut={props.settingsShortcut} />}>
        <Button testID={id("settings")} variant="default" size="lg" class="w-10 px-0" onPress={() => props.footer?.onOpenSettings()} accessibilityLabel={t("mobile.menu.settings")}><Icon name="settings-3" class="size-5" /></Button>
      </Tooltip>
    </View>
  </View>;
  const selectedProject = (key: string | null) => projects().find((project) => project.id === key) ?? null;
  const dialogs = () => {
    const project = selectedProject(worktreeProject());
    const target = deleting();
    const edited = selectedProject(editProject());
    const Picker = props.renderProjectPicker ?? DirectoryExplorerDialog;
    const WorktreeDialog = props.renderWorktreeDialog ?? NewWorktreeDialog;
    return <>
      <Picker {...props.directoryProps} isMobile={drawer() || props.directoryProps?.isMobile} open={dir()} onOpenChange={dir.set} />
      <WorktreeDialog {...props.worktreeProps} open={newWorktree()} onOpenChange={setWorktree}
        project={project ? { id: project.id, path: normalizePath(project.path) ?? project.path } : undefined}
        onWorktreeCreated={(path: string, created: { id: string }) => {
          // The dialog closes first, which clears worktreeProject.
          props.openNewSessionDraft?.({ selectedProjectId: created.id, directoryOverride: path, preserveDirectoryOverride: true });
          close();
        }} />
      {edited && props.renderProjectEdit ? props.renderProjectEdit(edited, () => editProject.set(null))
        : <MobileProjectEditSurface {...props.editProps} open={edited !== null} project={edited} onClose={() => editProject.set(null)} />}
      {target ? props.renderDeleteWorktree?.(target, () => deleting.set(null)) ?? <MobileDeleteWorktreeDialog {...props.deleteProps} open project={target.project} worktree={target.worktree} onClose={() => deleting.set(null)} /> : null}
    </>;
  };
  const searchShown = () => drawer() || searchOpen();
  effect(() => {
    const listed = searchShown() ? query() : "";
    const listedScope = scope();
    untracked(() => props.onSearchQueryChange?.(listed, listedScope));
  });
  const sidebarProps = liveProps(() => props.sidebarProps ?? {});
  const listProps = liveProps(() => props.listProps ?? {});
  const renderList = (list: Parameters<typeof MobileSessionList>[0]) => (
    <MobileSessionList {...list} {...listProps} closeSidebar={close} openId={openId()}
      projectActions={{ openProjectEdit: editProject.set, openNewWorktree }} requestWorktreeDelete={(project, worktree) => deleting.set({ project, worktree })} />
  );
  // Evaluating the sidebar spread in body() would subscribe the whole sheet
  // body, including its footer, to replacements of the sidebar props.
  const sidebar = () => (
    <SessionSidebar {...sidebarProps} mobileVariant isVisible={listActive()}
      phone={{ searchQuery: searchShown() ? query() : "", searchScope: scope(), clearSearch: () => changeQuery(""), onSearchStatusChange: status.set,
        renderList }} />
  );
  const body = () => <>
    <View testID={id("header")} class={`${MOBILE_HEADER_CLASS} ${drawer() ? "" : "border-b border-edge"}`}>
      {drawer() ? <View testID={id("close")} role="button" accessibilityLabel={t("mobile.surface.closeAria")} class={MOBILE_HEADER_BUTTON_CLASS} onPress={close}><Icon name="close" class="size-5" /></View>
        : !sort() && !isEmpty() ? <Button testID={id("toggle-search")} variant="chip" size="sm" accessibilityLabel={t("sessions.sidebar.header.actions.searchSessions")} pressed={searchOpen()} onPress={toggleSearch}><Icon name="search" class="size-4" /></Button> : null}
      <View class="ms-auto shrink-0 flex-row items-center gap-2">
        {sort() ? chip("done", t("mobile.sessions.doneEditing"), "check", () => { dragging.set(null); sort.set(false); }) : <>
          {chip("add-project", t("sessions.sidebar.header.actions.addProject"), "folder-add", () => dir.set(true))}
          {projects().length || props.rowDisplayProps?.hasMachines ? display() : null}
          {props.footer ? more(props.footer) : null}
          <Button testID={id("new-chat")} variant="default" size="sm" accessibilityLabel={t("mobile.sessions.newChat")} onPress={() => { props.openNewSessionDraft?.(); close(); }}>
            <Icon name="add" class="size-4" /><Text>{t("mobile.sessions.newChat")}</Text>
          </Button>
        </>}
      </View>
    </View>
    <View class="min-h-0 flex-1 flex-col">
      {!sort() && !isEmpty() && searchShown() ? <View class={`shrink-0 px-2 pb-1 ${drawer() ? "pt-1" : "pt-2"}`}>
        <SessionSearchInput testID={id("search")} value={query()} onSearch={changeQuery} onClose={drawer() ? undefined : toggleSearch} active={props.open} mobile
          class={drawer() ? "min-h-[45px]" : undefined}
          placeholder={t("mobile.sessions.search.placeholder")} clearLabel={t("mobile.sessions.clearSearchAria")}
          trailing={query() ? <><SearchStatusMark status={status()} scope={scope()} /><SearchInMenu mobile scope={scope()} scopes={props.searchScopes} onChange={scope.set} /></> : undefined} />
        {query() && props.searchFailure ? <Text accessibilityLiveRegion="polite" class={`px-2.5 pt-1 ${typography("micro")} text-muted-foreground`}>{props.searchFailure}</Text> : null}
      </View> : null}
      {isEmpty() ? <View testID={id("empty")} class="min-h-0 flex-1 items-center justify-center gap-3 px-6 text-center">
        <Text class={`${typography("ui-label")} text-foreground`}>{t("mobile.sessions.empty.noProjectsTitle")}</Text>
        <Text class={`${typography("meta")} text-muted-foreground`}>{t("mobile.sessions.empty.noProjectsDescription")}</Text>
        <View class="pt-2"><Button testID={id("empty-add")} variant="default" onPress={() => dir.set(true)} class="rounded-2xl px-5 py-3">
          <Icon name="folder-add" class="size-4" /><Text>{t("sessions.sidebar.header.actions.addProject")}</Text>
        </Button></View>
      </View> : null}
      {sort() ? <Scroll testID={id("order")} class="min-h-0 flex-1"><View class="gap-2 px-3 pb-4 pt-2">
        <Text class={`px-1 ${typography("micro")} text-muted-foreground`}>{t("mobile.sessions.editOrderHint")}</Text>
        <View class="gap-1.5"><Each of={manual()} key={(project) => project.id}>{(project) => <ReorderRow project={project()} />}</Each></View>
      </View></Scroll> : null}
      <View class={`min-h-0 flex-1 ${sort() || isEmpty() ? "hidden" : ""}`}>
        {sidebar()}
      </View>
      {hasFooter() ? footerRow() : null}
      {dialogs()}
    </View>
  </>;
  return drawer() ? <Dialog testID={id("drawer")} open={visible()} animation="none" closeOnEscape={false} closeOnBackdropPress={false} accessibilityLabel={t("mobile.sessions.sheet.title")} class="absolute inset-0">
    <View class={`h-full min-h-0 flex-col bg-background text-foreground ${props.open ? "" : "pointer-events-none"}`}
      accessibilityElementsHidden={!props.open} style={{ transform: motion.transform, paddingTop: fullWindowDialogTopInset(insets().top), paddingLeft: insets().left, paddingRight: insets().right, paddingBottom: keyboardFrame().height }}
      onTouchStartCapture={beginEdge} onTouchEndCapture={finishEdge} onTouchCancelCapture={() => { edgeStart = null; }}>{body()}</View>
  </Dialog> : <View testID={id("sidebar")} class="h-full min-h-0 flex-col">{body()}</View>;
}

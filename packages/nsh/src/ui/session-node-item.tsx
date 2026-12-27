import { computed, effect, platform, signal, View } from "nsh";
import type { JSX, PressEvent, ViewRef } from "nsh";

import { resolveSessionRowActionLayout } from "@/components/session/sidebar/sessions/sessionRowLayout";
import type { SessionNodeItemProps as ReactProps } from "@/components/session/sidebar/sessions/sessionNodeItemProps";
import type { useSessionRowContext } from "@/components/session/sidebar/sessions/useSessionRowContext";
import type { useSessionRowLiveState } from "@/components/session/sidebar/sessions/useSessionRowLiveState";
import type { useSessionRowPlace } from "@/components/session/sidebar/sessions/useSessionRowPlace";
import type { useSessionRowWork } from "@/components/session/sidebar/sessions/useSessionRowWork";
import { isPinnedZoneRowKey } from "@/components/session/sidebar/sessionSidebarRowModel";
import { formatSessionCompactDateLabel, formatSessionDateLabel } from "@/components/session/sidebar/utils";
import { getSessionGoal } from "@/lib/sessionGoalMetadata";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { isChatCoveredByPage, useUIStore } from "@/stores/useUIStore";
import { getSessionActivityTime } from "@/sync/session-ordering";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { isSessionPinned } from "@/lib/sessionPins";
import { getLeadAvatar } from "@/lib/sessionLead";
import { operatorChildRemoteOwner } from "@/lib/sessionOperatorChild";
import type { RowGuestMark } from "@/lib/guests/marks";

import { direction, t } from "../lib/i18n";
import { memo, select as readStore } from "../state/bind";
import { sameJson } from "../state/same-json";
import { ContextMenu } from "./context-menu";
import { dialogOpen } from "./dialog/open-dialogs";
import { DirectoryActionIndicator } from "./directory-action-indicator";
import { MenuTooltipScope, tooltipBlockedByMenu } from "./dropdown-menu/menu-window-dismiss";
import { createShownFocus } from "./focus";
import { GuestRowMarks } from "./guest-row-marks";
import { createHintReach } from "./hint-reach";
import { Icon } from "./icon";
import { ListedSessionRow } from "./listed-session-row";
import { createPressFocus } from "./press-focus";
import { rowPlaceMark } from "./row-place-mark";
import { RowPreviewMark } from "./row-preview";
import { SELECTED_TITLE, SelectedRowLook, themeRowStyle, themeRowText, type RowActivity } from "./selected-row-look";
import { SessionActivityDuration } from "./session-activity-duration";
import { SessionActivityIndicator } from "./session-activity-indicator";
import { DraggableSessionRow } from "./session-folder-dnd";
import { SessionRowActions, sessionRowClasses } from "./session-row-actions";
import type { SessionRowActionsProps } from "./session-row-actions";
import { SessionLeadSlot, SessionLeadToggle, SessionTreeChevron } from "./session-row-chevrons";
import { DoneHintMark, FolderGoneMark, HubOwnedMark, PendingRequestBadges, PinnedMark, SessionActionSpinner, SessionGoalMark } from "./session-row-marks";
import { SessionRowPrBadge } from "./session-row-pr-badge";
import { SessionRowRename } from "./session-row-rename";
import { SessionRowTooltipBody } from "./session-row-tooltip-body";
import { RowPlaceSlot, SessionTimelineRowBody } from "./session-timeline-row-body";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";
import { useSessionRowMenus } from "./use-session-row-menus";
import { typography } from "./typography";

type ActionLayout = SessionRowActionsProps["layout"];


const NO_PINS: ReadonlySet<string> = new Set();
export type SessionNodeItemProps = Omit<ReactProps, "children" | "startSessionWorktreeMenuLoad"> & {
  underMachine?: boolean;
  startSessionWorktreeMenuLoad?: ReactProps["startSessionWorktreeMenuLoad"];
  children?: JSX.Element;
  testID?: string;
  liveNode?: ReactProps["node"];
  place?: ReturnType<typeof useSessionRowPlace>;
  rowContext?: ReturnType<typeof useSessionRowContext>;
  liveState?: ReturnType<typeof useSessionRowLiveState>;
  work?: ReturnType<typeof useSessionRowWork>;
  /** What React's SessionActivityDuration reads by id: the running turn's start and the last turn's length. */
  turnDuration?: { startedAt?: number; settledMs?: number };
  folderGoneLabel?: string | null;
  expansionKey?: string;
  hasListedChildren?: boolean;
  hidePinnedMarker?: boolean;
  isPinnedSession?: boolean;
  showsOpenHiddenSession?: boolean;
  isVSCode?: boolean;
  actionLayout?: ActionLayout;
  rowPaddingStart?: number;
  selectionModeEnabled?: boolean;
  isRowSelected?: boolean;
  selectRow?: (event: PressEvent) => void;
  readAhead?: () => void;
  onOpenBlockingRequest?: (kind: "permission" | "form") => void;
  onOpenGuestMark?: (mark: RowGuestMark, sessionDirectory: string | null) => void;
  openTrackerItem?: (url: string, directory: string | null) => void;
  updatedLabel?: string;
  compactUpdatedLabel?: string;
  recap?: string | null;
  menuSupport?: Parameters<typeof useSessionRowMenus>[0]["menuSupport"];
};

const noWork = () => {};
const touch = platform.idiom === "phone" || platform.idiom === "pad";

export function SessionNodeItem(props: SessionNodeItemProps) {
  const look = SelectedRowLook();
  const rowMargin = ListedSessionRow() ? "my-px" : "my-0.5";
  const node = () => props.liveNode ?? props.node;
  const session = () => node().session;
  const title = () => session().title || t("sessions.sidebar.session.untitled");
  const rowKey = () => props.rowKey ?? session().id;
  const testID = () => props.testID ?? `session-node-item-${rowKey()}`;
  // As React's SessionNodeItem: pinned from the pinned set the row is given, the mark hidden in the
  // Pinned zone itself. Nothing passed isPinnedSession, so no row ever showed its pin.
  const pinned = () => props.isPinnedSession ?? isSessionPinned(props.pinnedSessionIds ?? NO_PINS, session().directory, session().id);
  const hidePinned = () => props.hidePinnedMarker ?? isPinnedZoneRowKey(rowKey());
  const directory = () => props.place ? props.place.sessionDirectory : session().directory || props.groupDirectory || null;
  const context = () => props.renderContext ?? "project";
  const twoLines = computed(() => context() === "timeline-mixed" || (context() === "project" && props.detailed === true));
  const compactTimeline = () => context() === "tree-chat" || context() === "mixed-compact";
  const timeline = () => twoLines() || compactTimeline();
  const expansionKey = () => props.expansionKey ?? `${context()}:${props.archivedBucket ? "archived" : "active"}:${session().id}`;
  const hasChildren = computed(() => props.hasListedChildren ?? node().children.length > 0);
  const expanded = () => props.expandedParents.has(expansionKey());
  const meta = () => props.rowContext;
  const live = () => props.liveState;
  const hovered = signal(false);
  const focusWithin = signal(false);
  const actionsFocus = createShownFocus();
  const preview = createHintReach({ accepts: () => !previewDisabled() && (hovered() || focusWithin()) });
  const tooltipScope = MenuTooltipScope();
  let titleButton: ViewRef | null = null;
  const pressFocus = createPressFocus();
  const endBadgeCount = (): 0 | 1 | 2 => {
    const count = (live()?.hasPendingPermission ? 1 : 0) + (live()?.hasPendingForm ? 1 : 0);
    return badgesAtEnd() && (!props.alwaysShowActions || props.isVSCode === true) ? (count === 2 ? 2 : 1) : 0;
  };
  const menus = useSessionRowMenus({
    get node() { return node(); },
    get sessionDirectory() { return directory(); },
    get sessionTitle() { return title(); },
    get sessionRowKey() { return rowKey(); },
    get menuInstanceKey() { return props.rowKey ? `session-menu:${rowKey()}` : expansionKey(); },
    get contextMenuInstanceKey() { return props.rowKey ? `session-context:${rowKey()}` : null; },
    get archivedBucket() { return props.archivedBucket ?? false; },
    get isPinnedSession() { return pinned(); },
    get canTrackWork() { return props.work?.canTrackWork ?? false; },
    get pinBlocksWork() { return props.work?.pinBlocksWork ?? false; },
    get isInWork() { return props.work?.isInWork ?? false; },
    toggleWork: () => props.work?.toggleWork(),
    get projectId() { return props.projectId; },
    get sessionProjectId() { return props.place?.sessionProjectId ?? null; },
    get folderOwnerKey() { return props.folderOwnerKey; },
    get hasFolderMutationAuthority() { return props.place?.hasFolderMutationAuthority ?? false; },
    get isZoneRow() { return context() === "timeline-mixed" || context() === "mixed-compact"; },
    get mobileVariant() { return props.mobileVariant; },
    get editingId() { return props.editingId; },
    get openSidebarMenuKey() { return props.openSidebarMenuKey; },
    get startSessionWorktreeMenuLoad() { return props.startSessionWorktreeMenuLoad; },
    get isStreaming() { return live()?.isStreaming; },
    get menuSupport() { return props.menuSupport; },
    setOpenSidebarMenuKey: (key: string | null) => props.setOpenSidebarMenuKey(key),
    setEditingId: (id: string | null) => props.setEditingId(id),
    setEditingRowKey: (key: string | null) => props.setEditingRowKey(key),
    setEditTitle: (value: string) => props.setEditTitle(value),
    createFolderAndStartRename: (scope: string, parent?: string | null) => props.createFolderAndStartRename(scope, parent),
    handleDeleteSession: (...args: Parameters<ReactProps["handleDeleteSession"]>) => props.handleDeleteSession(...args),
    handleRestoreSession: (record: ReactProps["node"]["session"]) => props.handleRestoreSession(record),
  });
  // React's useSessionRowPlace: the open session's row is active unless a page covers the chat.
  // Nothing in NSH passes \`place\`, so without this fallback no row was ever drawn as selected.
  const currentSessionId = readStore(useSessionUIStore, (state) => state.currentSessionId);
  // React's useZoneProjectNames: the second line names the project only while more than one exists.
  const zoneProjectNames = readStore(useProjectsStore, (state) => state.projects.length > 1);
  const chatCovered = readStore(useUIStore, isChatCoveredByPage);
  const active = () => (props.place ? !!props.place.isActive : currentSessionId() === session().id && !chatCovered()) || !!props.showsOpenHiddenSession;
  const selected = () => props.isRowSelected || (active() && !props.repeat);
  const activity = (): RowActivity => live()?.waitingOnUser ? "waiting" : live()?.isStreaming ? "busy" : live()?.isFailed ? "failed" : "idle";
  const openHere = () => props.place ? !!props.place.isActive : currentSessionId() === session().id && !chatCovered();
  const ownText = () => themeRowText(look(), { current: openHere(), activity: activity() }) ?? "text-foreground";
  const selectedTitle = () => active() ? look().title : SELECTED_TITLE;
  const editing = computed(() => props.editingId === session().id && props.editingRowKey === rowKey());
  const branchPlace = () => meta()?.branchPlace ?? props.secondaryMeta?.place ?? null;
  const machineName = () => meta()?.machineName ?? props.secondaryMeta?.machineName ?? null;
  const projectLabel = () => meta()?.tooltipProjectLabel ?? props.secondaryMeta?.projectLabel ?? null;
  const branchLabel = () => meta()?.tooltipBranchLabel ?? props.secondaryMeta?.branchLabel ?? null;
  const placeMark = memo(() => rowPlaceMark(props.underMachine && branchPlace() === "machine" ? null : branchPlace(), {
    space: t("sessions.sidebar.group.space"),
    machine: machineName() ? t("sessions.sidebar.group.machineNamed", { machine: machineName() ?? "" }) : t("sessions.sidebar.group.machine"),
  }), sameJson);
  const goalValue = memo(() => getSessionGoal(session()), (one, other) => one?.status === other?.status);
  const goal = () => {
    const value = goalValue();
    return value ? <SessionGoalMark goal={value} /> : null;
  };
  const toggle = () => props.toggleParent(expansionKey());
  const chevron = () => hasChildren() && !twoLines()
    ? <SessionTreeChevron testID={`${testID()}-expand`} expanded={expanded()} onToggle={toggle} /> : null;
  const lead = memo(() => getLeadAvatar(session()), sameJson);
  const leadSlot = (withChevron: boolean) => {
    const avatar = lead();
    return avatar ? <SessionLeadSlot sessionId={session().id} avatar={avatar} chevron={withChevron ? chevron() : null} alwaysShowActions={props.alwaysShowActions} /> : null;
  };
  const placeSlot = () => {
    const mark = placeMark();
    return mark ? <RowPlaceSlot mark={mark} /> : null;
  };
  const hasBadges = computed(() => !!(live()?.hasPendingPermission || live()?.hasPendingForm));
  const badgesAtEnd = () => hasBadges() && !twoLines() && !props.selectionModeEnabled;
  const layout = memo((): ActionLayout => props.actionLayout ?? resolveSessionRowActionLayout({
    isVSCode: props.isVSCode ?? false,
    alwaysShowActions: props.alwaysShowActions,
    archivedBucket: props.archivedBucket ?? false,
    mobileVariant: props.mobileVariant,
    canTrackWork: props.work?.canTrackWork ?? false,
    isTimelineRow: timeline(),
    isOneLineTimelineRow: compactTimeline(),
    isSessionMenuOpen: menus.isSessionMenuOpen,
    endBadgeCount: endBadgeCount(),
  }), sameJson);
  const badges = () => hasBadges() ? <PendingRequestBadges
    hasPermission={live()?.hasPendingPermission ?? false}
    hasForm={live()?.hasPendingForm ?? false}
    onOpen={props.selectionModeEnabled ? undefined : props.onOpenBlockingRequest}
  /> : null;
  const guestMarks = () => meta()?.guestMarks ?? [];
  const hasGuestMarks = computed(() => guestMarks().length > 0);
  const openGuestMark = (mark: RowGuestMark) => {
    if (mark.panel) props.handleSessionSelect(session().id, directory());
    if (mark.panel || mark.url) props.onOpenGuestMark?.(mark, directory());
  };
  const isZombie = computed(() => live()?.isZombie === true);
  const warning = () => isZombie() ? <Icon name="error-warning" class="h-4 w-4 text-status-warning" /> : null;
  const showsDoneHint = computed(() => props.work?.showDoneHint === true);
  const showsPin = computed(() => pinned() && !hidePinned() && !live()?.isSessionActionPending);
  const statusKind = computed(() => live()?.isSessionActionPending ? "action" : live()?.showStatusMarker && !live()?.waitingOnUser ? "activity" : null);
  const showsActivityTime = computed(() => !!live()?.showActivityDuration && !live()?.waitingOnUser);
  const archived = computed(() => props.archivedBucket === true);
  const showsFolderAction = computed(() => !archived() && !!directory() && context() !== "project");
  const status = () => statusKind() === "action" ? <SessionActionSpinner aiRenaming={live()?.isAiRenaming ?? false} />
    : statusKind() === "activity"
      ? <SessionActivityIndicator state={live()?.turnActivity ?? (live()?.isFailed ? "failed" : "unread")} tooltip /> : null;
  const refs = () => meta()?.refLines ?? [];
  const trackerDirectory = () => props.place?.trackerDirectory ?? null;
  const shownRef = memo(() => timeline() ? meta()?.primaryRef : undefined, sameJson);
  const pr = () => {
    const primaryRef = shownRef();
    return primaryRef ? <SessionRowPrBadge testID={`${testID()}-refs`} primaryRef={primaryRef} refLines={refs()} moreRefCount={meta()?.moreRefCount ?? 0} isOneLineTimelineRow={compactTimeline()} trackerDirectory={trackerDirectory()} openTrackerItem={props.openTrackerItem} /> : null;
  };
  const owner = computed(() => operatorChildRemoteOwner(session().metadata)?.hubLabel);
  const activityTime = () => getSessionActivityTime(session()) || Date.now();
  const select = (event: PressEvent) => {
    selectFromRow(event);
    if (event.clickCount === 2) props.handleSessionDoubleClick(session().id, title());
  };
  const selectFromRow = (event: PressEvent) => {
    if (props.selectRow) props.selectRow(event);
    else props.handleSessionSelect(session().id, directory());
  };
  const previewDisabled = () => props.isVSCode || menus.isSessionMenuOpen || dialogOpen() || tooltipBlockedByMenu(tooltipScope);
  effect(() => {
    if (previewDisabled() || editing()) preview.hide();
  });

  return () => editing() ? (
    <SessionRowRename testID={testID()} sessionRowKey={rowKey()} depth={props.depth ?? 0}
      isTwoLineRow={twoLines()} isOneLineTimelineRow={compactTimeline()} isActive={active()} repeat={props.repeat ?? false}
      timelineProject={meta()?.timelineProject ?? null} tooltipProjectLabel={projectLabel()} tooltipBranchLabel={branchLabel()}
      branchPlace={props.underMachine && branchPlace() === "machine" ? null : branchPlace()} machineName={machineName()} primaryRef={meta()?.primaryRef ?? null} moreRefCount={meta()?.moreRefCount ?? 0}
      goal={goal()} draft={props.editTitle} setDraft={props.setEditTitle} onSave={props.handleSaveEdit} onCancel={props.handleCancelEdit} />
  ) : (
    <>
      <DraggableSessionRow sessionId={session().id} dragKey={props.dragKey ?? rowKey()} ownerKey={props.folderOwnerKey ?? props.place?.selectionScopeKey ?? props.selectionScopeKey}
        sessionDirectory={directory()} sessionTitle={title()} archivedBucket={props.archivedBucket}>
        <ContextMenu triggerFocusable={false} onPointerOpen={() => { if (!touch && preview.over()) titleButton?.focus(); }} open={menus.isContextMenuOpen} onOpenChange={(open) => {
          menus.handleContextMenuOpenChange(open);
          if (open) return;
          menus.handleMenuOpenChangeComplete(false, "context");
          preview.menuClosed();
        }} renderTrigger={(menuKey) => (
          <View testID={testID()} style={[{ paddingStart: props.rowPaddingStart ?? 6 + (props.depth ?? 0) * 12 + (twoLines() ? 4 : 0) }, themeRowStyle(look(), { current: openHere(), activity: activity(), rtl: direction() === "rtl" })]}
            onMouseEnter={() => hovered.set(true)} onMouseMove={preview.area.onMouseMove} onMouseLeave={() => { hovered.set(false); preview.area.onMouseLeave(); }}
            focusable={false} onPress={selectFromRow} onFocusIn={() => { focusWithin.set(true); actionsFocus.set(true); menuKey.onFocusIn(); }} onFocusOut={() => { focusWithin.set(false); actionsFocus.set(false); menuKey.onFocusOut(); }} onKeyDown={menuKey.onKeyDown}
            class={`group relative ${rowMargin} cursor-pointer flex-row items-center rounded-md pe-2.5 ${twoLines() ? "py-1.5" : "gap-1.5 py-[5px]"} ${selected() ? `${look().fill} ${selectedTitle()}` : "hover:bg-interactive-hover/60"} ${props.isRowSelected ? "ring-1 ring-inset ring-border" : ""}`}>
            {!twoLines() ? leadSlot(true) ?? chevron() ?? placeSlot() ?? <View class="h-3.5 w-3.5 shrink-0" /> : null}
            <Tooltip disabled={previewDisabled()} reach={preview} hold={touch}
              side="right" sideOffset={8} class="max-w-xs text-start"
              content={<SessionRowTooltipBody sessionTitle={title()}
                updatedLabel={props.updatedLabel ?? formatSessionDateLabel(activityTime())}
                compactUpdatedLabel={props.compactUpdatedLabel ?? formatSessionCompactDateLabel(activityTime())}
                projectLabel={projectLabel()} branchLabel={branchLabel()} branchPlace={branchPlace()} machineName={machineName()}
                branchPrIconColor={meta()?.branchPrIconColor} refLines={refs()} trackerDirectory={trackerDirectory()} guestMarks={guestMarks()}
                recap={live()?.isStreaming ? null : props.recap ?? null} />}
              renderTrigger={(hint) => (
                <TooltipPressable {...hint} ref={(node) => { titleButton = node; pressFocus.ref(node); preview.triggerRef(node); }} testID={`${testID()}-main`}
                  onPressDown={pressFocus.onPressDown}
                  onFocus={() => { preview.focus.onFocus(); pressFocus.onFocus(); }} onBlur={() => { preview.focus.onBlur(); pressFocus.onBlur(); }} role="button" accessibilityLabel={title()}
                  accessibilityState={props.selectionModeEnabled ? { pressed: !!props.isRowSelected } : undefined} onPress={select}
                  onTouchStart={() => props.readAhead?.()}
                  class={`min-w-0 flex-1 flex-col overflow-hidden text-start focus-visible:ring-2 focus-visible:ring-ring focus-visible:bg-interactive-hover text-foreground ${timeline() || !props.alwaysShowActions ? "" : (props.isVSCode ? layout().vscodeAlwaysActionPaddingClass : layout().alwaysActionPaddingClass) ?? ""}`}>
                  <RowPreviewMark.Provider value={preview.setOverMark}>
                    <SessionTimelineRowBody testID={`${testID()}-body`} compact={!twoLines()} project={meta()?.timelineProject ?? null} projectLabel={projectLabel()} projectNamesShown={zoneProjectNames()}
                      title={title()} titleMark={twoLines() ? leadSlot(false) : null}
                      leadToggle={twoLines() && hasChildren() ? <SessionLeadToggle testID={`${testID()}-expand`} expanded={expanded()} onToggle={toggle} /> : null}
                      leadIconClassName={twoLines() && hasChildren() ? "opacity-0" : undefined}
                      titleClassName={selected() ? selectedTitle() : active() ? ownText() : live()?.showUnreadStatus || hasBadges() ? `font-semibold ${ownText()}` : live()?.isStreaming ? ownText() : "text-oc-title-rest"}
                      branchLabel={branchLabel()} placeMark={placeMark()} statusDot={status()}
                      pinnedMarker={<>
                        {showsPin() ? <PinnedMark /> : null}
                        {owner() ? <HubOwnedMark hub={owner() ?? ""} /> : null}
                        {!archived() ? <FolderGoneMark directory={session().directory} folderGoneLabel={props.folderGoneLabel} /> : null}
                      </>}
                      timeSlot={showsActivityTime() ? <SessionActivityDuration sessionId={session().id} running={live()?.isStreaming ?? false} startedAt={props.turnDuration?.startedAt} settledMs={props.turnDuration?.settledMs} className={typography("micro")} /> : null}
                      directoryIndicator={showsFolderAction() ? <DirectoryActionIndicator directory={directory() ?? ""} /> : null}
                      prBadge={pr()} zombieIndicator={timeline() ? warning() : null} goal={goal()}
                      marks={<>{!twoLines() && (lead() || hasChildren()) ? placeSlot() : null}{hasGuestMarks() ? <GuestRowMarks marks={guestMarks()} onOpen={openGuestMark} /> : null}</>}
                      badges={badgesAtEnd() ? null : badges()} endBadges={badgesAtEnd() ? badges() : null}
                      doneHint={showsDoneHint() ? <DoneHintMark /> : null}
                      metaActionsRoomClass={layout().endBadgeActionsRoomClass} metaPaddingClass={timeline() && props.alwaysShowActions ? (layout().showQuickArchiveAction ? "pe-13" : "pe-7") : undefined}
                      hideMetaOnHoverClass={props.alwaysShowActions && !props.isVSCode ? "" : sessionRowClasses(layout().coveredMetaFadeClass)}
                      actionsReserveClass={layout().actionsReserveClass} actionsMaskClass={layout().actionsMaskClass}
                      actionsHovered={hovered()} actionsFocused={actionsFocus.shown()} />
                  </RowPreviewMark.Provider>
                </TooltipPressable>
              )} />
            {!timeline() && !props.mobileVariant && isZombie() ? <View class="absolute inset-e-1 top-1/2 -translate-y-1/2 z-10">{warning()}</View> : null}
            <SessionRowActions testID={`${testID()}-actions`} layout={layout()} session={session()} sessionTitle={title()} archivedBucket={props.archivedBucket ?? false}
              isCurrentSession={props.place?.isCurrentSession ?? false} isTimelineRow={timeline()} isOneLineTimelineRow={compactTimeline()}
              alwaysShowActions={props.alwaysShowActions} isVSCode={props.isVSCode ?? false} isInWork={props.work?.isInWork ?? false}
              toggleWork={props.work?.toggleWork ?? noWork} setOpenSidebarMenuKey={props.setOpenSidebarMenuKey}
              handleDeleteSession={props.handleDeleteSession} isMenuOpen={menus.isMenuOpen} isSessionMenuOpen={menus.isSessionMenuOpen}
              onMenuOpenChange={menus.handleMenuOpenChange} onMenuOpenChangeComplete={(open: boolean) => menus.handleMenuOpenChangeComplete(open, "overflow")} menuContent={menus.sessionMenuContent} />
          </View>
        )}>{menus.contextMenuContent}</ContextMenu>
      </DraggableSessionRow>
      {hasChildren() && expanded() ? props.children : null}
      {menus.dialogs()}
    </>
  );
}

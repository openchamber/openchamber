import { computed, effect, signal, Text, untracked, View } from "nsh";
import type { JSX, ScrollRef } from "nsh";

import { findCurrentRowIndex } from "@/apps/mobileSidebar/mobileCurrentRow";
import { openMobileSession, renameMobileSession, runMobileSubtreeAction, selectMobileSession, toggleMobileSessionPin, toggleMobileSessionWork } from "@/apps/mobileSidebar/mobileSessionActions";
import { MOBILE_TREE_GEOMETRY } from "@/apps/mobileSidebar/mobileSidebarGeometry";
import { getSessionDirectory } from "@/apps/mobileSessionFields";
import { usePendingRequests } from "@/apps/usePendingRequests";
import { useSessionAiRenameAction } from "@/components/session/useSessionAiRenameAction";
import { collectSessionWorkInWork } from "@/components/session/sidebar/works/sidebarWorks";
import { isChatDirectoryPath } from "@/lib/chatDirectories";
import { normalizePath } from "@/lib/pathNormalization";
import { isSessionPinned } from "@/lib/sessionPins";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { useNodesStore } from "@/lib/locations/nodes-store";
import { traitsOf } from "@/lib/locations/traits";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useSessionPinnedStore } from "@/stores/useSessionPinnedStore";
import { useSessionTurnActivity } from "@/sync/global-session-status";
import { useSessionMarkedUnread, useSessionUnread } from "@/sync/session-unread";
import { useHasSessionTurnDuration } from "@/sync/session-turn-duration";
import { useMobileSidebarRowsStore } from "@/apps/mobileSidebar/mobileSidebarState";
import { isPinnedZoneRowKey, type SessionSidebarRow } from "@/components/session/sidebar/sessionSidebarRowModel";
import { clearSidebarFocus, requestPinTo, useSidebarSectionsUiStore } from "@/components/session/sidebar/sections/sectionActions";
import { selectBlockingBadgeSessions } from "@/components/session/sidebar/sessions/sessionNodeItemUtils";
import { useFolderGoneLabel } from "@/components/session/sidebar/sessions/useFolderGoneLabel";
import { useProjectLeads } from "@/components/session/sidebar/sessions/useProjectLeads";
import { useWorkRowGuestMarks } from "@/components/session/sidebar/sessions/useRowGuestMarks";
import { useShowsOpenHiddenSession } from "@/components/session/sidebar/sessions/useShowsOpenHiddenSession";
import { useZoneProjectNames } from "@/components/session/sidebar/sessions/useZoneProjectNames";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { sectionSpacingAfter } from "@/components/session/sidebar/sessionSidebarVirtualization";
import { isGroupWork } from "@/components/session/sidebar/works/sidebarWorks";
import { useWorktreeWork } from "@/components/session/sidebar/works/useWorktreeWork";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { isChatCoveredByPage, useUIStore } from "@/stores/useUIStore";
import { handSessionToLead, setSessionLead } from "@/sync/session-lead";
import { findBlockingRequestTarget, openBlockingRequestTarget, type BlockingRequestKind } from "@/sync/session-request-hooks";
import { takeOverSession } from "@/sync/session-take-over";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { openLeadAppearance } from "../ported/components/session/leadAppearanceRequest";
import { translateUi } from "../lib/i18n/ui-translate";
import { select, track } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { liveRow } from "./live-row";
import type { RowOf } from "./live-row";
import { scrollToMachineCheckout, type SidebarScrollRequest } from "./machine-checkout-scroll";
import { MobileShowControl } from "./mobile-row-parts";
import { MobileFolderRow, MobileGroupHeader, MobileProjectHeader, MobileProjectsCaption, MobileStatusRow, MobileZoneHeader } from "./mobile-section-rows";
import type { MobileSidebarProjectActions, MobileSidebarRows } from "./mobile-section-rows";
import { MobileSessionRow, type MobileLeadActions, type MobileRowStore, type MobileSessionActions } from "./mobile-session-row";
import { MobileSidebarFocusChip } from "./mobile-sidebar-focus-chip";
import { MobileWorktreeRow } from "./mobile-work-rows";
import { RemoteSessionRowHost } from "./remote-session-row-host";
import { ScrollableOverlay } from "./scrollable-overlay";
import { useSessionGuestActions } from "./session-menu-wiring";
import type { SessionProjectCollectionScroller } from "./session-project-collection";
import type { SessionProjectScrollerActions, SessionProjectScrollerModel } from "./session-project-scroller";
import { SessionSidebarDateHeading } from "./session-sidebar-header-presentation";
import { SessionSidebarRows } from "./session-sidebar-rows";
import { SidebarConversationRow, SidebarSearchArchivedCaption, SidebarSearchMore, SidebarSearchShowMore } from "./sidebar-conversation-row";
import { MobileDraftRowHost, MobileRunRowHost } from "./work-row-hosts";


const SESSION_ACTIONS: MobileSessionActions = {
  openMobileSession,
  selectMobileSession,
  renameMobileSession: (sessionId, title) => renameMobileSession(sessionId, title, translateUi),
  runMobileSubtreeAction: async (action, session) => { await runMobileSubtreeAction(action, session, translateUi); },
  toggleMobileSessionPin: (session, pinned) => toggleMobileSessionPin(session, pinned, translateUi),
  toggleMobileSessionWork: (session, sessionsInWork) => toggleMobileSessionWork(session, sessionsInWork, translateUi),
};
const LEAD_ACTIONS: MobileLeadActions = {
  setSessionLead: async (sessionId, directory, lead) => { await setSessionLead(sessionId, directory, lead); },
  handSessionToLead: async (sessionId, leadId) => { await handSessionToLead(sessionId, leadId); },
  takeOverSession: async (sessionId, directory) => { await takeOverSession(sessionId, directory); },
  openLeadAppearance: (session) => openLeadAppearance(session, null),
};
const ROW_STORE: MobileRowStore = {
  setRevealed: (key, revealed) => useMobileSidebarRowsStore.getState().setRevealed(key, revealed),
  arm: (key) => useMobileSidebarRowsStore.getState().arm(key),
  startRename: (key) => useMobileSidebarRowsStore.getState().startRename(key),
  stopRename: () => useMobileSidebarRowsStore.getState().stopRename(),
};
const machineNameOf = (directory: string | null | undefined) => {
  const nodeId = nodeIdOfLocation(directory);
  return nodeId ? track(useNodesStore).nodes.get(nodeId)?.name ?? null : null;
};
const HEADER_ROWS: MobileSidebarRows = {
  revealedKey: () => track(useMobileSidebarRowsStore).revealedKey,
  armedKey: () => track(useMobileSidebarRowsStore).armedKey,
  setRevealed: ROW_STORE.setRevealed,
  arm: ROW_STORE.arm,
};
const rowSwipe = (key: string) => {
  const state = track(useMobileSidebarRowsStore);
  return { revealed: state.revealedKey === key, armed: state.armedKey === key, renaming: state.renamingKey === key };
};

function MobileSessionRowHost(props: { row: RowOf<"session">; geometry: typeof MOBILE_TREE_GEOMETRY; toggleParent: (key: string) => void; close?: () => void }) {
  const pinnedIds = select(useSessionPinnedStore, (state) => state.ids);
  const pinnedInWork = select(useSessionDisplayStore, (state) => state.pinnedInWork);
  const directory = () => getSessionDirectory(props.row.node.session) || null;
  const pinned = () => isSessionPinned(pinnedIds(), directory(), props.row.node.session.id);
  const sessionsInWork = () => (props.row.ownsWork ? collectSessionWorkInWork(props.row.node) : []);
  const projectLeads = useHook(() => useProjectLeads(props.row.projectId ?? null, props.row.node.session.id));
  // React's row reads these live in the component; the NSH port lifts them to the row owner.
  const turnActivity = useHook(() => useSessionTurnActivity(props.row.node.session.id));
  const hasTurnDuration = useHook(() => useHasSessionTurnDuration(props.row.node.session.id, turnActivity() !== null));
  const unread = useHook(() => useSessionUnread(props.row.node.session.id));
  const markedUnread = useHook(() => useSessionMarkedUnread(props.row.node.session.id));
  const namingShown = select(useMobileSidebarRowsStore, (state) => state.revealedKey === props.row.key || state.renamingKey === props.row.key);
  const aiRename = useHook(() => useSessionAiRenameAction(props.row.node.session.id, props.row.node.session.directory, namingShown()));
  const showSubagentSessions = select(useSessionDisplayStore, (state) => state.showSubagentSessions);
  const folderGoneLabel = useHook(() => useFolderGoneLabel(props.row.archived ? null : props.row.node.session.directory));
  const badgeDirectory = () => directory() || normalizePath(props.row.groupDirectory);
  const pendingRequests = useHook(() => usePendingRequests(props.row.node, props.row.expanded === true, showSubagentSessions(), badgeDirectory()));
  const projectPath = select(useProjectsStore, (state) => state.projects.find((entry) => entry.id === props.row.projectId)?.path ?? null);
  const guests = useSessionGuestActions({
    get session() { return props.row.node.session; },
    get directory() { return directory(); },
    get projectPath() { return projectPath(); },
  });
  const chatCovered = select(useUIStore, isChatCoveredByPage);
  const showsOpenHiddenSession = useHook(() => useShowsOpenHiddenSession(props.row.node, props.row.expanded === true, showSubagentSessions(), chatCovered()));
  const openPendingRequest = (kind: BlockingRequestKind) => {
    const { node, projectId, expanded } = props.row;
    const target = findBlockingRequestTarget(selectBlockingBadgeSessions(node, expanded === true, badgeDirectory(), showSubagentSessions()), kind);
    if (target) openBlockingRequestTarget(target, (sessionId, targetDirectory) => openMobileSession(sessionId, targetDirectory, projectId, () => props.close?.()));
  };
  return <MobileSessionRow row={props.row} geometry={props.geometry} toggleParent={props.toggleParent} close={props.close}
    sessionActions={SESSION_ACTIONS} leadActions={LEAD_ACTIONS} projectLeads={projectLeads()} rowStore={ROW_STORE} swipe={rowSwipe(props.row.key)} aiRename={aiRename()}
    pinned={pinned()} pinnedInWork={pinnedInWork()} sessionsInWork={sessionsInWork()} isChatDirectory={isChatDirectoryPath(directory())} folderGoneLabel={folderGoneLabel()}
    unread={unread()} markedUnread={markedUnread()} turnActivity={turnActivity()} hasTurnDuration={hasTurnDuration()}
    pendingRequests={pendingRequests()} openPendingRequest={openPendingRequest} guestActions={guests.entries()} runGuestAction={guests.run} showsOpenHiddenSession={showsOpenHiddenSession()} />;
}

type WorktreeDeleteRequest = NonNullable<Parameters<typeof MobileWorktreeRow>[0]["requestWorktreeDelete"]>;

function MobileWorktreeWorkRow(props: { row: RowOf<"group-header">; geometry: typeof MOBILE_TREE_GEOMETRY; onToggle: (groupKey: string) => void; onNavigate?: () => void; requestWorktreeDelete?: WorktreeDeleteRequest }) {
  const hooked = useHook(() => {
    const work = useWorktreeWork({ group: props.row.group, projectId: props.row.projectId, collapsed: props.row.collapsed, onNavigate: () => props.onNavigate?.() });
    const marks = useWorkRowGuestMarks({
      space: Boolean(work.space) || Boolean(props.row.group.machine),
      projectId: work.project?.id ?? props.row.projectId ?? null,
      projectPath: work.project?.path ?? null,
      directory: work.directory,
      branch: work.branch,
    });
    return { work, marks, zoneProjectNames: useZoneProjectNames() };
  });
  const projects = select(useProjectsStore, (state) => state.projects);
  const mixedProject = () => (props.row.mixed && props.row.detailed && props.row.projectId ? projects().find((entry) => entry.id === props.row.projectId) ?? null : null);
  const refMark = () => {
    const { refs } = hooked().work;
    return refs.prSummary
      ? { icon: "git-pull-request" as const, color: refs.prColor, text: refs.prReference }
      : refs.primaryIssue ? { icon: refs.primaryIssue.icon, color: refs.primaryIssue.color, text: refs.primaryIssue.label } : null;
  };
  const pinWork = () => {
    const { work } = hooked();
    requestPinTo({ current: work.pinList, pin: (list) => { void work.setPin(true, list); }, unpin: () => { void work.setPin(false); } });
  };
  const leadAppearance = () => {
    const lead = hooked().work.lead;
    if (lead) openLeadAppearance(lead.session, null);
  };
  return <MobileWorktreeRow row={props.row} geometry={props.geometry} onToggle={props.onToggle} work={hooked().work}
    mixedProject={mixedProject()} showProjectName={hooked().zoneProjectNames}
    guestMarks={{ marks: hooked().marks }} refMark={refMark()} branchColor={hooked().work.refs.prColor ?? null}
    inPinnedZone={isPinnedZoneRowKey(props.row.key)} onPinWork={pinWork} onLeadAppearance={leadAppearance}
    onOpenSpaceActions={(id: string) => useSpacesStore.getState().openActionsSheet(id)} requestWorktreeDelete={props.requestWorktreeDelete}
    revealed={rowSwipe(props.row.key).revealed} renaming={rowSwipe(props.row.key).renaming}
    onRevealedChange={ROW_STORE.setRevealed} onStartRename={ROW_STORE.startRename} onStopRename={ROW_STORE.stopRename} />;
}

export type MobileSessionListProps = SessionProjectCollectionScroller & {
  // The collection hands the same collapse actions to the desktop scroller and to this list.
  actions: SessionProjectCollectionScroller["actions"] & Partial<Pick<SessionProjectScrollerActions, "toggleActivity" | "toggleCaption" | "retryStatus" | "changeVisibleCount" | "grantAccess" | "reviewTrust">>;
  closeSidebar?: () => void;
  openId?: number;
  projectLabels?: ReadonlyMap<string, string>;
  searchRow?: SessionProjectScrollerModel["searchRow"];
  workGroupKeys?: ReadonlySet<string>;
  toggleActivityZone?: (row: RowOf<"activity-header">) => void;
  toggleProjectsCaption?: (row: RowOf<"caption">) => void;
  applyShowControl?: (row: RowOf<"show-control">, control: "more" | "fewer") => void;
  retryGroupStatus?: (row: RowOf<"status">) => void;
  grantGroupAccess?: (row: RowOf<"status">) => Promise<void>;
  requestWorktreeDelete?: WorktreeDeleteRequest;
  projectActions?: MobileSidebarProjectActions;
  testID?: string;
};

const FLAT_TEXT_INSET = 12;
const geometry = MOBILE_TREE_GEOMETRY;
const noop = () => {};
const textInset = (row: RowOf<"status"> | RowOf<"show-control">) => row.flat ? FLAT_TEXT_INSET
  : row.detailed ? geometry.detailedLeft(row.depth ?? 0) : geometry.textLeft(row.depth ?? 0);

export function MobileSessionList(props: MobileSessionListProps) {
  const scrollElement = signal<ScrollRef | null>(null);
  const scrollRequest = signal<SidebarScrollRequest | null>(null);
  const focus = select(useSidebarSectionsUiStore, (state) => state.focus);
  const close = () => props.closeSidebar?.();
  const pinnedRowIndexes = () => {
    const { renamingKey } = track(useMobileSidebarRowsStore);
    const index = renamingKey ? props.model.rowModel.rowIndexByKey.get(renamingKey) : undefined;
    return new Set(index === undefined ? [] : [index]);
  };

  effect(() => {
    const keys = props.model.rowModel.rowIndexByKey;
    useMobileSidebarRowsStore.getState().forgetUnlisted((key) => keys.has(key));
  });
  effect(() => {
    const openId = props.openId;
    if (!openId) return;
    untracked(() => {
      const index = findCurrentRowIndex(props.model.rowModel.rows, {
        sessionId: useSessionUIStore.getState().currentSessionId,
        runKey: useUIStore.getState().runOverviewKey,
        projectId: props.model.groupProps.activeProjectId,
      });
      if (index >= 0) scrollRequest.set({ index, id: openId });
    });
  });
  scrollToMachineCheckout(() => props.model.rowModel, () => props.openId === 0 ? null : scrollElement(), scrollRequest.set);

  const controlID = (row: SessionSidebarRow, index = 0) => props.testID ? `${props.testID}-${row.key}-control-${index}` : undefined;
  const render = (item: () => SessionSidebarRow): JSX.Element => {
    const initial = untracked(item);
    switch (initial.kind) {
      case "activity-header": {
        const row = liveRow(item, "activity-header", initial);
        return <MobileZoneHeader rows={HEADER_ROWS} testID={controlID(initial)} row={row()} onToggle={() => (props.toggleActivityZone ?? props.actions.toggleActivity)?.(row())} />;
      }
      case "caption": {
        const row = liveRow(item, "caption", initial);
        return <MobileProjectsCaption rows={HEADER_ROWS} testID={controlID(initial)} row={row()} onToggle={() => (props.toggleProjectsCaption ?? props.actions.toggleCaption)?.(row())} />;
      }
      case "date-header": {
        const row = liveRow(item, "date-header", initial);
        return <SessionSidebarDateHeading day={row().day} inset={row().detailed ? geometry.detailedLeft(0) : geometry.textLeft(0)} className="pt-2 pb-1" />;
      }
      case "project-header": {
        const row = liveRow(item, "project-header", initial);
        const project = computed(() => row().section.project);
        const newSession = (lead?: true) => {
          props.actions.setActiveProjectIdOnly(project().id);
          const options: NonNullable<Parameters<typeof props.actions.openNewSessionDraft>[0]> = {
            selectedProjectId: project().id,
            directoryOverride: project().normalizedPath,
          };
          if (lead) options.lead = true;
          props.actions.openNewSessionDraft(options);
          close();
        };
        return <MobileProjectHeader
          rows={HEADER_ROWS}
          testID={controlID(initial)}
          newSessionTestID={controlID(initial, props.model.projectRepoStatus.get(project().id) ? 2 : 1)}
          row={row()}
          label={props.projectLabels?.get(project().id) ?? (project().label?.trim() || project().normalizedPath)}
          isRepo={Boolean(props.model.projectRepoStatus.get(project().id))}
          active={props.model.groupProps.activeProjectId === project().id}
          onToggle={() => props.actions.toggleProject(project().id)}
          onNewSession={() => newSession()}
          onNewLead={() => newSession(true)}
          actions={props.projectActions}
          onRemove={traitsOf(project().normalizedPath).foreignDisk ? undefined : () => props.actions.removeProject(project().id)}
        />;
      }
      case "group-header": {
        const row = liveRow(item, "group-header", initial);
        const isWork = computed(() => (props.workGroupKeys ? props.workGroupKeys.has(row().groupKey) : isGroupWork(row().group)));
        return () => isWork()
          ? <MobileWorktreeWorkRow row={row()} geometry={geometry} onToggle={props.actions.group.onToggleCollapsedGroup} onNavigate={props.closeSidebar} requestWorktreeDelete={props.requestWorktreeDelete} />
          : <MobileGroupHeader rows={HEADER_ROWS} row={row()} geometry={geometry} onToggle={props.actions.group.onToggleCollapsedGroup} />;
      }
      case "folder-header": {
        const row = liveRow(item, "folder-header", initial);
        return <MobileFolderRow rows={HEADER_ROWS} row={row()} geometry={geometry} />;
      }
      case "session": {
        const row = liveRow(item, "session", initial);
        return <MobileSessionRowHost row={row()} geometry={geometry} toggleParent={props.model.groupProps.toggleParent} close={props.closeSidebar} />;
      }
      case "search-result": {
        const row = liveRow(item, "search-result", initial);
        return <SidebarConversationRow {...(props.searchRow?.(row().result, true) ?? {})} result={row().result} context={row().context} mobile search={props.model.search} onOpened={close} />;
      }
      case "search-archived-caption":
        return <SidebarSearchArchivedCaption />;
      case "search-show-more": {
        const row = liveRow(item, "search-show-more", initial);
        return <SidebarSearchShowMore testID={controlID(initial)} mobile section={row().section} hidden={row().hidden} onShow={props.model.search?.showMore} />;
      }
      case "search-more": {
        const row = liveRow(item, "search-more", initial);
        return <SidebarSearchMore testID={controlID(initial)} mobile onLoadMore={() => props.model.search?.loadMore(row().section)} />;
      }
      case "run": {
        const row = liveRow(item, "run", initial);
        return <MobileRunRowHost row={row()} geometry={geometry} toggleParent={props.model.groupProps.toggleParent} onNavigate={close} />;
      }
      case "draft": {
        const row = liveRow(item, "draft", initial);
        return <MobileDraftRowHost row={row()} geometry={geometry} onNavigate={close} />;
      }
      case "remote-session": {
        const row = liveRow(item, "remote-session", initial);
        return <RemoteSessionRowHost row={row()} renderSession={render} onOpened={close} />;
      }
      case "show-control": {
        const row = liveRow(item, "show-control", initial);
        return <MobileShowControl more={row().more} fewer={row().fewer} hiddenNodes={row().hiddenNodes} indent={textInset(row())} onShow={(control: "more" | "fewer") => (props.applyShowControl ?? props.actions.changeVisibleCount)?.(row(), control)} />;
      }
      case "status": {
        const row = liveRow(item, "status", initial);
        return <MobileStatusRow machineName={machineNameOf(row().status.directory)} resumeOpenCodeFolder={(directory) => props.actions.reviewTrust?.(directory)} row={row()} indent={textInset(row())} onRetry={() => (props.retryGroupStatus ?? props.actions.retryStatus)?.(row())} onGrantAccess={() => { void (props.grantGroupAccess ?? props.actions.grantAccess)?.(row()); }} />;
      }
      case "empty": {
        const row = liveRow(item, "empty", initial);
        if (initial.emptyKind === "sidebar") return () => props.model.emptyState;
        if (initial.emptyKind === "search") return () => props.model.searchEmptyState;
        return (
          <Text class="py-1 text-[12px] leading-[17px] text-muted-foreground" style={{ paddingStart: geometry.textLeft(row().depth ?? 0) }}>
            {t(row().emptyKind === "section" ? "sessions.sidebar.sections.empty"
              : row().emptyKind === "section-loading" ? "sessions.sidebar.group.empty.loadingSessions"
              : row().emptyKind === "section-failed" ? "sessions.sidebar.group.empty.loadFailed"
              : "sessions.sidebar.group.empty.noArchivedSessions")}
          </Text>
        );
      }
      case "page":
        return null;
    }
  };
  const renderRow = (item: () => SessionSidebarRow) => {
    const identity = computed(() => `${item().kind}:${item().key}`);
    return () => {
      identity();
      const { kind, key } = untracked(item);
      return props.testID && kind !== "page" ? <View testID={`${props.testID}-${key}`}>{render(item)}</View> : render(item);
    };
  };

  return (
    <View testID={props.testID} class="min-h-0 flex-1">
      <MobileSidebarFocusChip testID={props.testID ? `${props.testID}-focus` : undefined} focus={focus()} clearSidebarFocus={clearSidebarFocus} />
      <ScrollableOverlay ref={(scroll) => scrollElement.set(scroll)} outerClass="min-h-0 flex-1" class="px-3 pb-4" useScrollShadow disableHorizontal>
        <SessionSidebarRows
          model={props.model.rowModel}
          scrollElement={scrollElement()}
          pinnedRowIndexes={pinnedRowIndexes()}
          renderRow={renderRow}
           onFirstVisibleIndexChange={noop}
           onVisibleSessionRow={props.actions.onVisibleSessionRow}
          guideSlotStartPx={geometry.base}
          scrollRequest={scrollRequest()}
          sectionSpacingAfter={sectionSpacingAfter}
        />
      </ScrollableOverlay>
    </View>
  );
}

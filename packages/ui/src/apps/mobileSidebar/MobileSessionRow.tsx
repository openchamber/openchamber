import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { SessionActivityDuration } from '@/components/session/SessionActivityDuration';
import { SessionActivityIndicator } from '@/components/session/SessionActivityIndicator';
import { SessionReadMenuItem } from '@/components/session/SessionReadMenuItem';
import { useFolderGoneLabel } from '@/components/session/sidebar/sessions/useFolderGoneLabel';
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu';
import { toast } from '@/components/ui';
import { GuestIcon } from '@/components/layout/GuestRailIcon';
import { useGuestActions } from '@/hooks/useGuestSurfaces';
import { guestSessionActions, type GuestActionEntry } from '@/lib/guests/actions';
import { runGuestSessionAction } from '@/lib/guests/session-action';
import { useSessionMessageRecordsForExport } from '@/sync/use-sync';
import { useSessionAiRenameAction } from '@/components/session/useSessionAiRenameAction';
import { collectNodeDescendantIds, resolveTooltipBranchLabel, selectBlockingBadgeSessions } from '@/components/session/sidebar/sessions/sessionNodeItemUtils';
import { useShowsOpenHiddenSession } from '@/components/session/sidebar/sessions/useShowsOpenHiddenSession';
import { TimelineProjectName } from '@/components/session/sidebar/sessions/SessionTimelineRowBody';
import { useZoneProjectNames } from '@/components/session/sidebar/sessions/useZoneProjectNames';
import { useSessionRefLines } from '@/components/session/sidebar/sessions/useSessionRefLines';
import { useSessionRowGuestMarks } from '@/components/session/sidebar/sessions/useRowGuestMarks';
import { normalizePath } from '@/lib/pathNormalization';
import { MobileGuestMarks } from './MobileGuestMarks';
import { refTintStyle } from '@/lib/source-control/prVisualState';
import { isMultiLineTimelineContext, isPinnedZoneRowKey, sessionExpansionKey, type SessionSidebarRow } from '@/components/session/sidebar/sessionSidebarRowModel';
import { isChatDirectoryPath } from '@/lib/chatDirectories';
import { useMachineBranch } from '@/hooks/useMachineBranch';
import { useI18n } from '@/lib/i18n';
import { TrackBlockedByPinItem } from '@/components/session/sidebar/sessions/TrackBlockedByPinItem';
import { isSessionPinned } from '@/lib/sessionPins';
import { isDoneSuggested } from '@/lib/sessionWorkMetadata';
import { isOperatorChildSession } from '@/lib/sessionOperatorChild';
import { getLeadAvatar } from '@/lib/sessionLead';
import { LeadAvatarIcon } from '@/components/session/LeadAvatarIcon';
import { openLeadAppearance } from '@/components/session/leadAppearanceRequest';
import type { Session } from '@/lib/opencode/model';
import { handSessionToLead, setSessionLead } from '@/sync/session-lead';
import { useProjectLeads } from '@/components/session/sidebar/sessions/useProjectLeads';
import { takeOverSession } from '@/sync/session-take-over';
import { getSessionGoal } from '@/lib/sessionGoalMetadata';
import { collectSessionWorkInWork } from '@/components/session/sidebar/works/sidebarWorks';
import { cn } from '@/lib/utils';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { useSessionPinnedStore } from '@/stores/useSessionPinnedStore';
import { useSessionMultiSelectStore } from '@/stores/useSessionMultiSelectStore';
import { isChatCoveredByPage, useUIStore } from '@/stores/useUIStore';
import { useSessionTurnActivity } from '@/sync/global-session-status';
import { findBlockingRequestTarget, openBlockingRequestTarget } from '@/sync/sync-context';
import type { BlockingRequestKind } from '@/sync/session-request-hooks';
import { useHasSessionTurnDuration } from '@/sync/session-turn-duration';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useSessionMarkedUnread, useSessionUnread } from '@/sync/session-unread';
import { getSessionDirectory } from '../mobileSessionFields';
import { MobileProjectIcon } from '../MobileProjectIcon';
import { MobileSessionRenameForm } from '../MobileSessionRenameForm';
import { UnderMachineContext } from '@/components/session/sidebar/works/underMachine';
import { useMachineActionUnavailable } from '@/components/session/sidebar/works/useMachineActionUnavailable';
import { MenuAvailability } from '@/components/ui/menu-availability';
import { MobileSessionGoalGlyph, MobileSessionPendingBadgeButtons, MobileSessionPendingBadges } from '../MobileSessionStateBadges';
import { MobileSessionRowActions, MobileSwipeActionsRow, ROW_ACTION_SLOT_WIDTH, ROW_ACTIONS_WIDTH } from '../MobileSessionSwipe';
import { mobileSessionTitleClass } from '../mobileSessionTitle';
import { usePendingRequests } from '../usePendingRequests';
import { changeMobileWorktreePin, openMobileSession, renameMobileSession, runMobileSubtreeAction, selectMobileSession, toggleMobileSessionPin, toggleMobileSessionWork } from './mobileSessionActions';
import type { MobileTreeGeometry } from './mobileSidebarGeometry';
import { useMobileRowSwipe, useMobileSidebarActions, useMobileSidebarRowsStore } from './mobileSidebarState';
import { MobileRowMenu } from './MobileRowMenu';
import { copySessionLink } from '@/lib/sessionClipboard';
import { MOBILE_ACTIVE_ROW_CLASS, MobileRowChevron, MobileSlotChevron, MobileSlotMark, MobileTwoLineLayout } from './mobileRowParts';
import { rowPlaceIcon } from '@/components/session/sidebar/sessions/rowPlace';

type SessionRowModel = Extract<SessionSidebarRow, { kind: 'session' }>;


const HandToLeadItems: React.FC<{ session: Session; projectId: string | null }> = ({ session, projectId }) => {
  const { t } = useI18n();
  const leads = useProjectLeads(projectId, session.id);
  return leads.map((lead) => {
    const avatar = getLeadAvatar(lead);
    return (
      <ContextMenuItem key={lead.id} onClick={() => { void handSessionToLead(session.id, lead.id).catch(() => toast.error(t('sessions.sidebar.session.handToLead.failed'))); }}>
        {avatar ? <LeadAvatarIcon sessionId={lead.id} avatar={avatar} className="me-1 size-4" /> : null}
        <span className="min-w-0 max-w-[15rem] truncate">{t('sessions.sidebar.session.menu.handToNamedLead', { title: lead.title || t('sessions.sidebar.session.untitled') })}</span>
      </ContextMenuItem>
    );
  });
};

export const MobileSessionRow: React.FC<{
  row: SessionRowModel;
  geometry: MobileTreeGeometry;
  toggleParent: (key: string) => void;
}> = ({ row, geometry, toggleParent }) => {
  const { t } = useI18n();
  const actions = useMobileSidebarActions();
  const { node, depth } = row;
  const session = node.session;
  const directory = getSessionDirectory(session);
  const unavailable = useMachineActionUnavailable(directory);
  const { revealed, armed, renaming } = useMobileRowSwipe(row.key);
  const title = session.title?.trim() || t('mobile.sessions.untitled');
  const aiRename = useSessionAiRenameAction(session.id, session.directory, revealed || renaming);
  const selectionModeEnabled = useSessionMultiSelectStore((state) => state.enabled);
  const isRowSelected = useSessionMultiSelectStore(
    React.useCallback((state) => state.selectedIds.has(session.id), [session.id]),
  );
  const toggleSelected = useSessionMultiSelectStore((state) => state.toggleSelected);
  const isCurrent = useSessionUIStore((state) => state.currentSessionId === session.id);
  const chatCovered = useUIStore(isChatCoveredByPage);
  const active = isCurrent && !chatCovered;
  const isUnread = useSessionUnread(session.id);
  const markedUnread = useSessionMarkedUnread(session.id);
  const turnActivity = useSessionTurnActivity(session.id);
  const isStreaming = turnActivity !== null;
  const showUnread = !isStreaming && isUnread && (!active || markedUnread);
  const hasActivityDuration = useHasSessionTurnDuration(session.id, isStreaming);
  const showActivityDuration = (isStreaming || showUnread) && hasActivityDuration;
  const hasChildren = row.expanded !== undefined;
  const expanded = row.expanded === true;
  const showSubagentSessions = useSessionDisplayStore((state) => state.showSubagentSessions);
  const badgeDirectory = directory || normalizePath(row.groupDirectory);
  const pendingRequests = usePendingRequests(node, expanded, showSubagentSessions, badgeDirectory);
  const showsOpenHiddenSession = useShowsOpenHiddenSession(node, expanded, showSubagentSessions, chatCovered);
  const highlighted = active || showsOpenHiddenSession;
  const topLevel = !session.parentID;
  const sessionWorkEnabled = useUIStore((state) => state.sessionWorkEnabled);
  const sessionDoneHintEnabled = useUIStore((state) => state.sessionDoneHintEnabled);
  const pinned = useSessionPinnedStore((state) => isSessionPinned(state.ids, directory || null, session.id));
  const pinnedInWork = useSessionDisplayStore((state) => state.pinnedInWork);
  const ownsTrackableWork = sessionWorkEnabled && row.ownsWork && topLevel && !isChatDirectoryPath(directory);
  const pinBlocksWork = ownsTrackableWork && (pinned || row.worktreePin !== undefined) && !pinnedInWork;
  const ownsWork = ownsTrackableWork && !pinBlocksWork;
  const sessionsInWork = React.useMemo(() => (ownsWork ? collectSessionWorkInWork(node) : []), [node, ownsWork]);
  const work = ownsWork
    ? { inWork: sessionsInWork.length > 0, onToggle: () => { void toggleMobileSessionWork(session, sessionsInWork, t); } }
    : undefined;
  const pin = topLevel && directory ? { pinned, onToggle: () => toggleMobileSessionPin(session, pinned, t) } : undefined;
  const inPinnedZone = isPinnedZoneRowKey(row.key);
  const showDoneHint = sessionDoneHintEnabled && Boolean(work?.inWork) && !isStreaming && isDoneSuggested(session);
  const detailed = row.detailed === true || isMultiLineTimelineContext(row.renderContext);
  const project = useProjectsStore(React.useCallback(
    (state) => (detailed && row.renderContext === 'timeline-mixed' && row.projectId ? state.projects.find((entry) => entry.id === row.projectId) ?? null : null),
    [detailed, row.projectId, row.renderContext],
  ));
  const projectNamed = useZoneProjectNames();
  const place = row.secondaryMeta?.place ?? null;
  const machineName = place === 'machine' ? row.secondaryMeta?.machineName ?? null : null;
  const machineBranch = useMachineBranch(place === 'machine' ? normalizePath(session.directory ?? null) : null);
  const branch = place === 'machine'
    ? machineBranch ?? row.secondaryMeta?.branchLabel ?? null
    : resolveTooltipBranchLabel(row.secondaryMeta, node.worktree?.branch ?? null);
  const { refLines } = useSessionRefLines(session, node.worktree, false);
  const primaryRef = refLines[0] ?? null;
  const moreRefCount = Math.max(0, refLines.length - 1);
  const refMark = (withLabel: boolean) => (primaryRef ? (
    <span
      role="img"
      aria-label={refLines.map((line) => line.text).join(', ')}
      className="inline-flex shrink-0 items-center gap-0.5 typography-micro text-muted-foreground"
    >
      <Icon name={primaryRef.icon} className={cn('size-3', primaryRef.color && 'oc-ref-tint')} style={primaryRef.color ? refTintStyle(primaryRef.color) : undefined} />
      {withLabel ? <span className="leading-none tabular-nums">{primaryRef.label}</span> : null}
      {withLabel && moreRefCount > 0 ? <span className="leading-none tabular-nums text-muted-foreground">+{moreRefCount}</span> : null}
    </span>
  ) : null);
  const underMachine = React.useContext(UnderMachineContext);
  const machineMark = place === 'machine' && !underMachine
    ? <Icon name="server" className="size-3.5 shrink-0 text-muted-foreground" aria-hidden={false} role="img" aria-label={machineName ? t('sessions.sidebar.group.machineNamed', { machine: machineName }) : t('sessions.sidebar.group.machine')} />
    : null;
  const projectRoot = useProjectsStore(React.useCallback(
    (state) => (row.projectId ? state.projects.find((entry) => entry.id === row.projectId)?.path ?? null : null),
    [row.projectId],
  ));
  const guestMarks = useSessionRowGuestMarks({
    shown: true,
    sessionId: session.id,
    directory: normalizePath(session.directory ?? null),
    projectId: row.projectId ?? null,
    projectRoot,
    worktree: node.worktree,
    inProjectTree: row.renderContext === 'project' && !row.archived,
    metaBranch: place ? null : row.secondaryMeta?.branchLabel ?? null,
  });
  const toggleSessionSelection = () => toggleSelected(session.id, row.selectionScopeKey, collectNodeDescendantIds(node), row.key);
  const marks = <MobileGuestMarks marks={selectionModeEnabled ? [] : guestMarks} onOpenRow={() => selectMobileSession(session, row.projectId, actions.close)} />;
  const toggle = hasChildren
    ? () => toggleParent(sessionExpansionKey(row.renderContext, row.archived, session.id))
    : undefined;

  const swipeRevealed = selectionModeEnabled ? false : revealed;
  const setRevealed = (next: boolean) => useMobileSidebarRowsStore.getState().setRevealed(row.key, next);
  const select = () => {
    if (selectionModeEnabled) {
      if (revealed) setRevealed(false);
      toggleSessionSelection();
      return;
    }
    if (revealed) {
      setRevealed(false);
      return;
    }
    selectMobileSession(session, row.projectId, actions.close);
  };
  const stopRename = () => useMobileSidebarRowsStore.getState().stopRename();
  const guestActions = guestSessionActions(useGuestActions([directory, projectRoot]), isCurrent);
  const loadRecords = useSessionMessageRecordsForExport();
  const runGuestAction = (entry: GuestActionEntry) => {
    void runGuestSessionAction({
      entry,
      t,
      session: { id: session.id, title: session.title, directory },
      loadRecords: () => (directory
        ? loadRecords({ directory, sessionID: session.id }).catch(() => null)
        : Promise.resolve(null)),
      onLoadFailed: () => toast.error(t('sessions.sidebar.session.export.failedLoadHistory')),
    });
  };
  const waitingOnUser = pendingRequests.hasPermission || pendingRequests.hasForm;
  const openPendingRequest = (kind: BlockingRequestKind) => {
    if (revealed) {
      setRevealed(false);
      return;
    }
    const target = findBlockingRequestTarget(selectBlockingBadgeSessions(node, expanded, badgeDirectory, showSubagentSessions), kind);
    if (target) openBlockingRequestTarget(target, (sessionId, targetDirectory) => openMobileSession(sessionId, targetDirectory, row.projectId, actions.close));
  };
  const pendingBadgeButtons = waitingOnUser && !renaming && !selectionModeEnabled
    ? <MobileSessionPendingBadgeButtons {...pendingRequests} onOpen={openPendingRequest} />
    : null;
  const liveOutcome = useGlobalSessionsStore(React.useCallback(
    (state) => state.entityById.get(session.id)?.outcome ?? session.outcome,
    [session.id, session.outcome],
  ));
  const isFailed = !aiRename.pending && !isStreaming && liveOutcome === 'failed';
  const liveState = aiRename.pending
    ? <Icon name="loader-4" className="size-3 shrink-0 animate-spin text-status-info" aria-label={t('sessions.aiRename.generating')} />
    : (isStreaming || isFailed || showUnread) && !waitingOnUser ? <SessionActivityIndicator state={turnActivity ?? (isFailed ? 'failed' : 'unread')} /> : null;
  const timeSlot = showActivityDuration && !waitingOnUser
    ? <SessionActivityDuration sessionId={session.id} running={isStreaming} className="shrink-0 typography-micro" />
    : null;
  const folderGoneLabel = useFolderGoneLabel(row.archived ? null : session.directory);
  const pinMarker = <>
    {pinned && !inPinnedZone ? <Icon name="pushpin" className="size-3 shrink-0 text-muted-foreground" aria-label={t('sessions.sidebar.session.status.pinned')} /> : null}
    {folderGoneLabel ? <Icon name="alert" className="size-3 shrink-0 text-status-warning" role="img" aria-hidden={false} aria-label={folderGoneLabel} /> : null}
  </>;
  const leadAvatar = getLeadAvatar(session);
  const leadMarker = leadAvatar
    ? <LeadAvatarIcon sessionId={session.id} avatar={leadAvatar} className="-me-1 size-3 shrink-0" role="img" aria-hidden={false} aria-label={t('sessions.sidebar.session.leadMark')} />
    : null;
  const doneHint = showDoneHint
    ? <Icon name="check" className="size-3.5 shrink-0 text-muted-foreground" aria-label={t('sessions.sidebar.session.work.doneSuggested')} />
    : null;
  const titleText = (
    <span dir="auto" className={cn('block min-w-0 flex-1 truncate oc-ui-start-align typography-ui-label', mobileSessionTitleClass({ active: highlighted || (selectionModeEnabled && isRowSelected), repeat: row.repeat, unread: showUnread, running: isStreaming, pending: pendingRequests }))}>
      {title}
    </span>
  );
  const renameForm = (indent: number, className?: string) => (
    <MobileSessionRenameForm
      initialTitle={title}
      indent={indent}
      aiRename={aiRename}
      className={className}
      onSubmit={(next) => {
        stopRename();
        void renameMobileSession(session.id, next, t);
      }}
      onCancel={stopRename}
    />
  );

  let content: React.ReactNode;
  if (detailed) {
    const lead = project ? <>
      <MobileProjectIcon project={project} size="xs" />
      {projectNamed ? <TimelineProjectName project={project} separated={false} /> : null}
    </> : null;
    const hasSecondLine = Boolean(project || branch || machineMark || getSessionGoal(session) || primaryRef || waitingOnUser);
    content = (
      <MobileTwoLineLayout
        indent={geometry.detailedLeft(depth)}
        onSelect={renaming ? undefined : select}
        ariaPressed={selectionModeEnabled ? isRowSelected : undefined}
        chevron={toggle ? <MobileRowChevron expanded={expanded} label={title} kind="session" onToggle={toggle} /> : null}
        firstLine={renaming
          ? renameForm(0, 'h-[1lh] pe-0 typography-ui-label [&_button]:size-6 [&_button>svg]:size-3.5')
          : <>
            {leadMarker}
            {titleText}
            {doneHint}
            {hasSecondLine ? null : marks}
            {pinMarker}
            {liveState}
            {timeSlot}
          </>}
        secondLine={hasSecondLine ? <>
          {machineMark}
          {lead}
          {branch ? <>
            {place === 'space'
              ? <Icon name={rowPlaceIcon(place)} className="size-3.5 shrink-0" aria-hidden={false} role="img" aria-label={t('sessions.sidebar.group.space')} />
              : <Icon name="git-branch" className="size-3.5 shrink-0" />}
            <span className="block min-w-0 truncate typography-micro">{branch}</span>
          </> : null}
          <span className="ms-auto flex shrink-0 items-center gap-1.5">
            <MobileSessionGoalGlyph session={session} />
            {refMark(true)}
            {marks}
            {pendingBadgeButtons
              ? <span aria-hidden="true" className="invisible flex shrink-0 items-center gap-1.5"><MobileSessionPendingBadges {...pendingRequests} /></span>
              : <MobileSessionPendingBadges {...pendingRequests} />}
          </span>
        </> : null}
        secondLineEnd={pendingBadgeButtons}
      />
    );
  } else {
    const placeMark = machineMark ?? (place === 'space'
      ? <Icon name={rowPlaceIcon(place)} className="size-3.5 shrink-0 text-muted-foreground" aria-hidden={false} role="img" aria-label={t('sessions.sidebar.group.space')} />
      : null);
    const leadingMarks = [
      leadAvatar ? <LeadAvatarIcon key="lead" sessionId={session.id} avatar={leadAvatar} className="size-3.5 shrink-0" role="img" aria-hidden={false} aria-label={t('sessions.sidebar.session.leadMark')} /> : null,
      placeMark ? <React.Fragment key="place">{placeMark}</React.Fragment> : null,
    ].filter((mark) => mark !== null);
    const [slotMark = null, ...marksAfterSlot] = leadingMarks;
    content = <>
      {toggle ? (
        <MobileSlotChevron slotLeft={geometry.slotLeft(depth)}>
          <MobileRowChevron expanded={expanded} label={title} kind="session" onToggle={toggle} />
        </MobileSlotChevron>
      ) : slotMark ? <MobileSlotMark slotLeft={geometry.slotLeft(depth)}>{slotMark}</MobileSlotMark> : null}
      {renaming ? renameForm(geometry.textLeft(depth)) : (
        <button
          type="button"
          className={cn('flex h-9 min-w-0 flex-1 items-center gap-2.5 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', pendingBadgeButtons ? 'pe-2.5' : 'pe-3.5')}
          style={{ paddingInlineStart: geometry.textLeft(depth), touchAction: 'manipulation' }}
          aria-pressed={selectionModeEnabled ? isRowSelected : undefined}
          onClick={select}
        >
          {toggle ? leadingMarks : marksAfterSlot}
          {titleText}
          {doneHint}
          <MobileSessionGoalGlyph session={session} />
          {refMark(false)}
          {marks}
          {pendingBadgeButtons ? null : <MobileSessionPendingBadges {...pendingRequests} />}
          {pinMarker}
          {liveState}
          {timeSlot}
        </button>
      )}
      {pendingBadgeButtons ? <span className="flex h-9 shrink-0 items-center gap-2.5 pe-3.5">{pendingBadgeButtons}</span> : null}
    </>;
  }

  const menu = (
    <MenuAvailability reason={unavailable}>
      <SessionReadMenuItem sessionId={session.id} Item={ContextMenuItem} showShortcut={false} />
      <ContextMenuItem onClick={() => useMobileSidebarRowsStore.getState().startRename(row.key)}>
        <Icon name="edit" className="me-1 size-4" />
        {t('sessions.sidebar.session.menu.rename')}
      </ContextMenuItem>
      {pin ? (
        <ContextMenuItem onClick={pin.onToggle}>
          <Icon name={pin.pinned ? 'unpin' : 'pushpin'} className="me-1 size-4" />
          {pin.pinned ? t('sessions.sidebar.session.menu.unpin') : t('sessions.sidebar.session.menu.pin')}
        </ContextMenuItem>
      ) : null}
      {row.worktreePin ? (
        <ContextMenuItem onClick={() => { if (row.worktreePin) changeMobileWorktreePin(row.worktreePin, t); }}>
          <Icon name="unpin" className="me-1 size-4" />
          {t('sessions.sidebar.work.menu.unpinWorktree')}
        </ContextMenuItem>
      ) : null}
      {work ? (
        <ContextMenuItem onClick={work.onToggle}>
          <Icon name={work.inWork ? 'check' : 'eye'} className="me-1 size-4" />
          {work.inWork ? t('sessions.sidebar.session.work.markDone') : t('sessions.sidebar.session.work.track')}
        </ContextMenuItem>
      ) : pinBlocksWork ? <TrackBlockedByPinItem Item={ContextMenuItem} touch /> : null}
      {topLevel && !isOperatorChildSession(session) ? (
        <ContextMenuItem onClick={() => { void setSessionLead(session.id, directory || null, !leadAvatar).catch(() => toast.error(t('sessions.sidebar.session.lead.failed'))); }}>
          <Icon name="lead" className="me-1 size-4" />
          {leadAvatar ? t('sessions.sidebar.session.menu.stopLead') : t('sessions.sidebar.session.menu.makeLead')}
        </ContextMenuItem>
      ) : null}
      {topLevel && !isOperatorChildSession(session) && leadAvatar ? (
        <ContextMenuItem onClick={() => openLeadAppearance(session, null)}>
          <LeadAvatarIcon sessionId={session.id} avatar={leadAvatar} className="me-1 size-4" />
          {t('sessions.sidebar.session.menu.leadAppearance')}
        </ContextMenuItem>
      ) : null}
      {topLevel && !isOperatorChildSession(session) && !leadAvatar ? <HandToLeadItems session={session} projectId={row.projectId ?? null} /> : null}
      {isOperatorChildSession(session) ? (
        <ContextMenuItem onClick={() => { void takeOverSession(session.id, directory || null).catch(() => toast.error(t('sessions.sidebar.session.takeOver.failed'))); }}>
          <Icon name="user" className="me-1 size-4" />
          {t('sessions.sidebar.session.menu.takeOver')}
        </ContextMenuItem>
      ) : null}
      <ContextMenuItem onClick={() => { void copySessionLink(session.id, t); }}>
        <Icon name="link" className="me-1 size-4" />
        {t('sessions.sidebar.session.menu.copySessionLink')}
      </ContextMenuItem>
      <ContextMenuItem onClick={() => { void runMobileSubtreeAction('archive', session, t); }}>
        <Icon name="archive" className="me-1 size-4" />
        {t('sessions.sidebar.bulkActions.archive')}
      </ContextMenuItem>
      {guestActions.length > 0 ? <ContextMenuSeparator /> : null}
      {guestActions.map((entry) => (
        <ContextMenuItem key={`${entry.guest.id}:${entry.action.id}`} onClick={() => runGuestAction(entry)}>
          <GuestIcon icon={entry.icon} iconSrc={entry.iconSrc} className="me-1 size-4" />
          {entry.action.label}
        </ContextMenuItem>
      ))}
    </MenuAvailability>
  );

  return (
    <MobileRowMenu disabled={renaming || revealed || selectionModeEnabled} menu={menu}>
    <MobileSwipeActionsRow
      actionsWidth={unavailable || selectionModeEnabled ? 0 : ROW_ACTIONS_WIDTH + (work ? ROW_ACTION_SLOT_WIDTH : 0) + (pin ? ROW_ACTION_SLOT_WIDTH : 0)}
      revealed={swipeRevealed}
      onRevealedChange={setRevealed}
      dataActiveSession={highlighted}
      sessionId={session.id}
      sessionActivity={waitingOnUser ? 'waiting' : isStreaming ? 'busy' : isFailed ? 'failed' : 'idle'}
      contentClassName={cn('relative flex w-full items-center bg-background transition-colors', ((highlighted && !row.repeat) || (selectionModeEnabled && isRowSelected)) && MOBILE_ACTIVE_ROW_CLASS, selectionModeEnabled && isRowSelected && 'ring-1 ring-inset ring-border')}
      actions={(
        <MobileSessionRowActions
          sessionId={session.id}
          title={title}
          revealed={swipeRevealed}
          confirmingDelete={armed}
          onArchive={() => { setRevealed(false); void runMobileSubtreeAction('archive', session, t); }}
          onRequestDelete={() => useMobileSidebarRowsStore.getState().arm(row.key)}
          onConfirmDelete={() => { setRevealed(false); void runMobileSubtreeAction('delete', session, t); }}
          onRequestRename={() => useMobileSidebarRowsStore.getState().startRename(row.key)}
          onRevealedChange={setRevealed}
          work={work}
          pin={pin}
        />
      )}
    >
      {content}
    </MobileSwipeActionsRow>
    </MobileRowMenu>
  );
};

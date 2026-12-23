import React from 'react';
import { requestPinTo } from '@/components/session/sidebar/sections/sectionActions';
import { ArrowsMerge } from '@/components/icons/ArrowsMerge';
import { Icon } from '@/components/icon/Icon';
import { Spinner } from '@/components/ui/spinner';
import { ContextMenuItem } from '@/components/ui/context-menu';
import { CollapsedActivityIndicator } from '@/components/session/sidebar/sessions/collapsedActivityIndicator';
import { useCollapsedSessionActivityState } from '@/components/session/sidebar/sessions/collapsedActivityState';
import { DirectoryActionIndicator } from '@/components/session/sidebar/sessions/DirectoryActionIndicator';
import { TimelineProjectName } from '@/components/session/sidebar/sessions/SessionTimelineRowBody';
import { useZoneProjectNames } from '@/components/session/sidebar/sessions/useZoneProjectNames';
import { useRunWork } from '@/components/session/sidebar/sessions/useRunWork';
import { isPinnedZoneRowKey, type SessionSidebarRow } from '@/components/session/sidebar/sessionSidebarRowModel';
import { useSessionDraftRow } from '@/components/session/sidebar/works/useSessionDraftRow';
import { useWorktreeWork } from '@/components/session/sidebar/works/useWorktreeWork';
import { useWorkRowGuestMarks } from '@/components/session/sidebar/sessions/useRowGuestMarks';
import { MobileGuestMarks } from './MobileGuestMarks';
import { SessionActivityDuration } from '@/components/session/SessionActivityDuration';
import { LeadAvatarIcon } from '@/components/session/LeadAvatarIcon';
import { openLeadAppearance } from '@/components/session/leadAppearanceRequest';
import { SpaceStatusMark } from '@/components/session/spaces/SpaceStatus';
import { MachineStatusMark } from '@/components/session/sidebar/works/MachineStatus';
import { UnderMachineContext } from '@/components/session/sidebar/works/underMachine';
import { MenuAvailability } from '@/components/ui/menu-availability';
import { useSpacesStore } from '@/lib/spaces/spaces-store';
import { useI18n } from '@/lib/i18n';
import { refTintStyle } from '@/lib/source-control/prVisualState';
import { cn } from '@/lib/utils';
import { useGitBranchLabel } from '@/stores/useGitStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useSessionMultiSelectStore } from '@/stores/useSessionMultiSelectStore';
import { MobileProjectIcon } from '../MobileProjectIcon';
import { MobileRunProviderLogos } from '../MobileRunProviderLogos';
import { MobileSessionRenameForm } from '../MobileSessionRenameForm';
import { MobileSwipeActionsRow, ROW_ACTION_SLOT_WIDTH } from '../MobileSessionSwipe';
import type { MobileTreeGeometry } from './mobileSidebarGeometry';
import { MobileRowMenu } from './MobileRowMenu';
import { TakeOverWorktreeItem } from '@/components/session/sidebar/works/TakeOverWorktreeItem';
import { useMobileRowSwipe, useMobileSidebarActions, useMobileSidebarRowsStore } from './mobileSidebarState';
import { MOBILE_ACTIVE_ROW_CLASS, MOBILE_ACTIVE_TITLE_CLASS, MobileRowChevron, MobileSlotChevron, MobileSlotMark, MobileSwipeAction, MobileTwoLineLayout } from './mobileRowParts';

const ONE_LINE_ROW_CLASS = 'flex h-9 min-w-0 flex-1 items-center gap-2.5 pe-3.5 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring';

const useMixedRowProject = (projectId: string | null, shown: boolean) => useProjectsStore(React.useCallback(
  (state) => (shown && projectId ? state.projects.find((entry) => entry.id === projectId) ?? null : null),
  [projectId, shown],
));

export const MobileWorktreeRow: React.FC<{
  row: Extract<SessionSidebarRow, { kind: 'group-header' }>;
  geometry: MobileTreeGeometry;
  onToggle: (groupKey: string) => void;
}> = ({ row, geometry, onToggle }) => {
  const { t } = useI18n();
  const actions = useMobileSidebarActions();
  const { revealed, renaming } = useMobileRowSwipe(row.key);
  const selectionModeEnabled = useSessionMultiSelectStore((state) => state.enabled);
  const swipeRevealed = selectionModeEnabled ? false : revealed;
  const work = useWorktreeWork({ group: row.group, projectId: row.projectId, collapsed: row.collapsed, onNavigate: actions.close });
  const { worktree, space, spaceName, machineLocation, project, refs, label, secondName, branch, title, inWork, selected, finishing, worktreeRemoving, activityState } = work;
  const guestMarks = useWorkRowGuestMarks({ space: Boolean(space) || Boolean(row.group.machine), projectId: project?.id ?? row.projectId ?? null, projectPath: project?.path ?? null, directory: work.directory, branch });
  const marks = <MobileGuestMarks marks={selectionModeEnabled ? [] : guestMarks} onOpenRow={() => work.open()} />;
  const projectNamed = useZoneProjectNames();
  const mixedProject = useMixedRowProject(row.projectId, row.mixed && row.detailed);
  const expandable = !row.empty;
  const expanded = !row.collapsed;
  const toggle = expandable ? () => onToggle(row.groupKey) : undefined;
  const setRevealed = (next: boolean) => useMobileSidebarRowsStore.getState().setRevealed(row.key, next);
  const after = (action: () => void) => () => {
    setRevealed(false);
    action();
  };
  const select = () => {
    if (selectionModeEnabled) {
      if (revealed) setRevealed(false);
      return;
    }
    if (revealed) {
      setRevealed(false);
      return;
    }
    work.open();
  };
  const stopRename = () => useMobileSidebarRowsStore.getState().stopRename();
  const stateMark = worktreeRemoving || finishing
    ? <Spinner className="size-3" />
    : activityState ? <CollapsedActivityIndicator state={activityState} /> : null;
  const underMachine = React.useContext(UnderMachineContext);
  const machineMark = machineLocation && !underMachine
    ? <Icon name="server" className="size-3.5 shrink-0 text-muted-foreground" aria-hidden={false} role="img" aria-label={t('sessions.sidebar.group.machineNamed', { machine: machineLocation.name })} />
    : null;
  const branchMark = space ? (
    <Icon name="instance" className="size-3.5 shrink-0 text-muted-foreground" aria-hidden={false} role="img" aria-label={t('sessions.sidebar.group.space')} />
  ) : (
    <Icon
      name="git-branch"
      className={cn('size-3.5 shrink-0', refs.prColor ? 'oc-ref-tint' : 'text-muted-foreground')}
      style={refs.prColor ? refTintStyle(refs.prColor) : undefined}
      aria-hidden={false}
      role="img"
      aria-label={t('sessions.sidebar.work.worktreeMark')}
    />
  );
  const duration = work.durationSessionId
    ? <SessionActivityDuration sessionId={work.durationSessionId} running={Boolean(work.runningSessionId)} className="shrink-0 typography-micro" />
    : null;
  const refMark = refs.prSummary
    ? { icon: 'git-pull-request' as const, color: refs.prColor, text: refs.prReference }
    : refs.primaryIssue ? { icon: refs.primaryIssue.icon, color: refs.primaryIssue.color, text: refs.primaryIssue.label } : null;
  const ref = refMark ? (
    <span
      className="inline-flex shrink-0 items-center gap-0.5 typography-micro text-muted-foreground"
    >
      <Icon name={refMark.icon} className={cn('size-3', refMark.color && 'oc-ref-tint')} style={refMark.color ? refTintStyle(refMark.color) : undefined} />
      {row.detailed && refMark.text ? <span className="leading-none tabular-nums">{refMark.text}</span> : null}
    </span>
  ) : null;
  const titleText = (
    <span
      dir="auto"
      className={cn(
        'block min-w-0 flex-1 truncate oc-ui-start-align typography-ui-label',
        selected
          ? MOBILE_ACTIVE_TITLE_CLASS
          : activityState === 'unread' || activityState === 'permission' || activityState === 'form'
            ? 'font-semibold text-foreground'
            : activityState === 'active' ? 'text-foreground' : 'oc-title-rest',
      )}
    >
      {label}
    </span>
  );
  const leadMark = work.lead
    ? <LeadAvatarIcon sessionId={work.lead.session.id} avatar={work.lead.avatar} className="-me-1 size-3 shrink-0" role="img" aria-hidden={false} aria-label={t('sessions.sidebar.session.leadMark')} />
    : null;
  const renameForm = (indent: number, className?: string) => (
    <MobileSessionRenameForm
      initialTitle={title ?? ''}
      indent={indent}
      className={className}
      placeholder={branch ?? spaceName ?? t('sessions.sidebar.work.rename.placeholder')}
      onSubmit={(next) => {
        stopRename();
        void work.saveTitle(next);
      }}
      onCancel={stopRename}
    />
  );
  const missing = worktree?.worktreeStatus === 'missing' ? (
    <span className="inline-flex shrink-0 items-center text-status-warning" role="img" aria-label={t('sessions.sidebar.group.worktreeMissing')}>
      <Icon name="alert" className="size-3" />
    </span>
  ) : space ? <SpaceStatusMark spaceId={space.id} /> : machineLocation ? <MachineStatusMark nodeId={machineLocation.nodeId} /> : null;
  const directoryIndicator = row.group.directory ? <DirectoryActionIndicator directory={row.group.directory} /> : null;
  const pinMark = work.pinned && !isPinnedZoneRowKey(row.key)
    ? <Icon name="pushpin" className="size-3 shrink-0 text-muted-foreground" aria-label={t('sessions.sidebar.session.status.pinned')} />
    : null;

  let content: React.ReactNode;
  if (row.detailed) {
    content = (
      <MobileTwoLineLayout
        indent={geometry.detailedLeft(row.depth)}
        onSelect={renaming ? undefined : select}
        ariaLabel={t('sessions.sidebar.work.openAria', { label })}
        chevron={toggle ? <MobileRowChevron expanded={expanded} kind="work" label={label} onToggle={toggle} /> : null}
        firstLine={renaming
          ? renameForm(0, 'h-[1lh] pe-0 typography-ui-label [&_button]:size-6 [&_button>svg]:size-3.5')
          : <>{leadMark}{titleText}{missing}{pinMark}{directoryIndicator}{stateMark}{duration}</>}
        secondLine={<>
          {machineMark}
          {mixedProject ? <MobileProjectIcon project={mixedProject} size="xs" /> : null}
          {mixedProject && projectNamed ? <TimelineProjectName project={mixedProject} separated={false} /> : null}
          {branchMark}
          {secondName && !(mixedProject && projectNamed && secondName === title) ? <span dir="auto" className="block min-w-0 truncate typography-micro">{secondName}</span> : null}
          <span className="ms-auto flex shrink-0 items-center gap-1.5">{ref}{marks}</span>
        </>}
      />
    );
  } else {
    const leadingMarks = [
      work.lead ? <LeadAvatarIcon key="lead" sessionId={work.lead.session.id} avatar={work.lead.avatar} className="size-3.5 shrink-0" role="img" aria-hidden={false} aria-label={t('sessions.sidebar.session.leadMark')} /> : null,
      machineMark ? <React.Fragment key="machine">{machineMark}</React.Fragment> : null,
      <React.Fragment key="work">{branchMark}</React.Fragment>,
    ].filter((mark) => mark !== null);
    const [slotMark, ...marksAfterSlot] = leadingMarks;
    content = <>
      {toggle
        ? <MobileSlotChevron slotLeft={geometry.slotLeft(row.depth)}><MobileRowChevron expanded={expanded} kind="work" label={label} onToggle={toggle} /></MobileSlotChevron>
        : <MobileSlotMark slotLeft={geometry.slotLeft(row.depth)}>{slotMark}</MobileSlotMark>}
      {renaming ? renameForm(geometry.textLeft(row.depth)) : (
        <button
          type="button"
          className={ONE_LINE_ROW_CLASS}
          style={{ paddingInlineStart: geometry.textLeft(row.depth), touchAction: 'manipulation' }}
          aria-label={t('sessions.sidebar.work.openAria', { label })}
          onClick={select}
        >
          {toggle ? leadingMarks : marksAfterSlot}
          {titleText}
          {missing}
          {pinMark}
          {ref}
          {marks}
          {directoryIndicator}
          {stateMark}
          {duration}
        </button>
      )}
    </>;
  }

  const slots = (work.workAction ? 1 : 0) + (work.canRename ? 1 : 0) + (space ? 1 : 0) + (work.canPin ? 1 : 0) + (work.canArchive ? 1 : 0) + (work.canDeleteWorktree ? 1 : 0);
  const pinWork = () => requestPinTo({ unpinLabel: t('sessions.sidebar.work.menu.unpin'), current: work.pinList, pin: (list) => { void work.setPin(true, list); }, unpin: () => { void work.setPin(false); } });
  const menu = (
    <MenuAvailability reason={work.unavailable}>
      {work.canMarkUnread ? (
        <ContextMenuItem onClick={work.toggleRead}>
          <Icon name={work.hasUnread ? 'chat-check' : 'checkbox-circle'} className="me-1 size-4" />
          {work.hasUnread ? t('sessions.sidebar.session.menu.markRead') : t('sessions.sidebar.session.menu.markUnread')}
        </ContextMenuItem>
      ) : null}
      {work.workAction ? (
        <ContextMenuItem disabled={finishing || worktreeRemoving} onClick={work.toggleWork}>
          <Icon name={inWork ? 'check' : 'eye'} className="me-1 size-4" />
          {inWork ? t('sessions.sidebar.session.work.markDone') : t('sessions.sidebar.session.work.track')}
        </ContextMenuItem>
      ) : null}
      {worktree ? <TakeOverWorktreeItem path={work.directory} Item={ContextMenuItem} iconClassName="me-1 size-4" /> : null}
      {work.canRename ? (
        <ContextMenuItem onClick={() => useMobileSidebarRowsStore.getState().startRename(row.key)}>
          <Icon name="edit" className="me-1 size-4" />
          {t('sessions.sidebar.work.menu.rename')}
        </ContextMenuItem>
      ) : null}
      {work.canPin ? (
        <ContextMenuItem onClick={pinWork}>
          <Icon name={work.pinned ? 'unpin' : 'pushpin'} className="me-1 size-4" />
          {work.pinned ? t('sessions.sidebar.work.menu.unpin') : t('sessions.sidebar.work.menu.pin')}
        </ContextMenuItem>
      ) : null}
      {work.lead ? (
        <ContextMenuItem onClick={() => { if (work.lead) openLeadAppearance(work.lead.session, null); }}>
          <LeadAvatarIcon sessionId={work.lead.session.id} avatar={work.lead.avatar} className="me-1 size-4" />
          {t('sessions.sidebar.session.menu.leadAppearance')}
        </ContextMenuItem>
      ) : null}
      {work.canArchive ? (
        <ContextMenuItem disabled={finishing} onClick={() => { void work.finish(true); }}>
          <Icon name="archive" className="me-1 size-4" />
          {t('sessions.sidebar.work.menu.archive')}
        </ContextMenuItem>
      ) : null}
      {work.canDeleteWorktree && worktree && project && <ContextMenuItem onClick={() => actions.requestWorktreeDelete({ id: project.id, path: worktree.projectDirectory }, worktree)}>
        <Icon name="delete-bin" className="me-1 size-4" />
        {t('sessions.sidebar.group.actions.deleteWorktree')}
      </ContextMenuItem>}
    </MenuAvailability>
  );

  return (
    <MobileRowMenu disabled={revealed || renaming || worktreeRemoving || selectionModeEnabled} menu={menu}>
    <MobileSwipeActionsRow
      actionsWidth={work.unavailable || selectionModeEnabled ? 0 : slots * ROW_ACTION_SLOT_WIDTH}
      revealed={swipeRevealed}
      onRevealedChange={setRevealed}
      dataActiveSession={selected}
      contentClassName={cn('relative flex w-full items-center bg-background transition-colors', selected && MOBILE_ACTIVE_ROW_CLASS, worktreeRemoving && 'opacity-60')}
      actions={<>
        {work.workAction ? (
          <MobileSwipeAction
            icon={inWork ? 'check' : 'eye'}
            tone={inWork ? 'success' : 'default'}
            label={inWork ? t('sessions.sidebar.session.work.markDone') : t('sessions.sidebar.session.work.track')}
            revealed={swipeRevealed}
            disabled={finishing || worktreeRemoving}
            onClick={after(work.toggleWork)}
          />
        ) : null}
        {work.canRename ? (
          <MobileSwipeAction
            icon="edit"
            label={t('sessions.sidebar.work.menu.rename')}
            revealed={swipeRevealed}
            onClick={() => useMobileSidebarRowsStore.getState().startRename(row.key)}
          />
        ) : null}
        {space ? (
          <MobileSwipeAction
            icon="more"
            label={t('spaces.actions.menuAria', { label })}
            revealed={swipeRevealed}
            onClick={after(() => useSpacesStore.getState().openActionsSheet(space.id))}
          />
        ) : null}
        {work.canPin ? (
          <MobileSwipeAction
            icon={work.pinned ? 'unpin' : 'pushpin'}
            label={work.pinned ? t('sessions.sidebar.work.menu.unpin') : t('sessions.sidebar.work.menu.pin')}
            revealed={swipeRevealed}
            onClick={after(pinWork)}
          />
        ) : null}
        {work.canArchive ? (
          <MobileSwipeAction
            icon="archive"
            label={t('sessions.sidebar.work.menu.archive')}
            revealed={swipeRevealed}
            disabled={finishing}
            onClick={after(() => { void work.finish(true); })}
          />
        ) : null}
        {work.canDeleteWorktree && worktree ? (
          <MobileSwipeAction
            icon="delete-bin"
            tone="destructive"
            label={t('sessions.sidebar.group.actions.deleteWorktree')}
            revealed={swipeRevealed}
            onClick={after(() => {
              if (project) actions.requestWorktreeDelete({ id: project.id, path: worktree.projectDirectory }, worktree);
            })}
          />
        ) : null}
      </>}
    >
      {content}
    </MobileSwipeActionsRow>
    </MobileRowMenu>
  );
};

export const MobileRunRow: React.FC<{
  row: Extract<SessionSidebarRow, { kind: 'run' }>;
  geometry: MobileTreeGeometry;
  toggleParent: (key: string) => void;
}> = ({ row, geometry, toggleParent }) => {
  const { t } = useI18n();
  const actions = useMobileSidebarActions();
  const { run } = row;
  const { revealed, renaming } = useMobileRowSwipe(row.key);
  const selectionModeEnabled = useSessionMultiSelectStore((state) => state.enabled);
  const swipeRevealed = selectionModeEnabled ? false : revealed;
  const work = useRunWork(run, row.laneNodes, actions.close);
  const activityNodes = React.useMemo(() => [...row.laneNodes], [row.laneNodes]);
  const activityState = useCollapsedSessionActivityState({ nodes: activityNodes, blockingSessionIds: row.blockingSessionIds });
  const activity = activityState ? <CollapsedActivityIndicator state={activityState} /> : null;
  const projectNamed = useZoneProjectNames();
  const mixedProject = useMixedRowProject(row.projectId, row.detailed && row.renderContext === 'timeline-mixed');
  const expanded = row.expanded;
  const toggle = row.laneNodes.length > 0 ? () => toggleParent(row.expansionKey) : undefined;
  const laneCount = run.lanes.length;
  const setRevealed = (next: boolean) => useMobileSidebarRowsStore.getState().setRevealed(row.key, next);
  const after = (action: () => void) => () => {
    setRevealed(false);
    action();
  };
  const select = () => {
    if (selectionModeEnabled) {
      if (revealed) setRevealed(false);
      return;
    }
    if (revealed) {
      setRevealed(false);
      return;
    }
    work.open();
  };
  const stopRename = () => useMobileSidebarRowsStore.getState().stopRename();
  const runMark = <ArrowsMerge className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />;
  const titleText = (
    <span dir="auto" className={cn('block min-w-0 flex-1 truncate oc-ui-start-align typography-ui-label', work.isActive ? MOBILE_ACTIVE_TITLE_CLASS : 'oc-title-rest')}>
      {run.title}
    </span>
  );
  const renameForm = (indent: number, className?: string) => (
    <MobileSessionRenameForm
      initialTitle={run.title}
      indent={indent}
      className={className}
      onSubmit={(next) => {
        stopRename();
        void work.rename(next);
      }}
      onCancel={stopRename}
    />
  );
  const ariaLabel = t('sessions.sidebar.run.openOverviewAria', { title: run.title });

  let content: React.ReactNode;
  if (row.detailed) {
    content = (
      <MobileTwoLineLayout
        indent={geometry.detailedLeft(row.depth)}
        onSelect={renaming ? undefined : select}
        ariaLabel={ariaLabel}
        chevron={toggle ? <MobileRowChevron expanded={expanded} kind="run" label={run.title} onToggle={toggle} /> : null}
        firstLine={renaming
          ? renameForm(0, 'h-[1lh] pe-0 typography-ui-label [&_button]:size-6 [&_button>svg]:size-3.5')
          : <>{titleText}{activity}</>}
        secondLine={<>
          {mixedProject ? <MobileProjectIcon project={mixedProject} size="xs" /> : null}
          {mixedProject && projectNamed ? <TimelineProjectName project={mixedProject} separated={false} /> : null}
          {runMark}
          <span className="block min-w-0 flex-auto truncate typography-micro">
            {laneCount === 1
              ? t('sessions.sidebar.run.laneCountSingle', { count: laneCount })
              : t('sessions.sidebar.run.laneCountPlural', { count: laneCount })}
          </span>
          <MobileRunProviderLogos providerIDs={run.providerIDs} />
        </>}
      />
    );
  } else {
    content = <>
      {toggle
        ? <MobileSlotChevron slotLeft={geometry.slotLeft(row.depth)}><MobileRowChevron expanded={expanded} kind="run" label={run.title} onToggle={toggle} /></MobileSlotChevron>
        : <MobileSlotMark slotLeft={geometry.slotLeft(row.depth)}>{runMark}</MobileSlotMark>}
      {renaming ? renameForm(geometry.textLeft(row.depth)) : (
        <button
          type="button"
          className={ONE_LINE_ROW_CLASS}
          style={{ paddingInlineStart: geometry.textLeft(row.depth), touchAction: 'manipulation' }}
          aria-label={ariaLabel}
          onClick={select}
        >
          {titleText}
          <MobileRunProviderLogos providerIDs={run.providerIDs} />
          {activity}
        </button>
      )}
    </>;
  }

  return (
    <MobileSwipeActionsRow
      actionsWidth={selectionModeEnabled ? 0 : (work.sessionWorkEnabled ? 4 : 3) * ROW_ACTION_SLOT_WIDTH}
      revealed={swipeRevealed}
      onRevealedChange={setRevealed}
      dataActiveSession={work.isActive}
      contentClassName={cn('relative flex w-full items-center bg-background transition-colors', work.isActive && MOBILE_ACTIVE_ROW_CLASS)}
      actions={<>
        {work.sessionWorkEnabled ? (
          <MobileSwipeAction
            icon={work.inWork ? 'check' : 'eye'}
            tone={work.inWork ? 'success' : 'default'}
            label={work.inWork ? t('sessions.sidebar.session.work.markDone') : t('sessions.sidebar.session.work.track')}
            revealed={swipeRevealed}
            disabled={work.busy}
            onClick={after(() => { void work.toggleWork(); })}
          />
        ) : null}
        <MobileSwipeAction icon="git-merge" glyph={<ArrowsMerge className="size-[18px]" aria-hidden="true" />} label={t('sessions.sidebar.run.menu.openOverview')} revealed={swipeRevealed} onClick={after(work.openOverview)} />
        <MobileSwipeAction icon="edit" label={t('multirun.overview.rename.aria')} revealed={swipeRevealed} onClick={() => useMobileSidebarRowsStore.getState().startRename(row.key)} />
        <MobileSwipeAction icon="archive" label={t('multirun.overview.archive.action')} revealed={swipeRevealed} disabled={work.busy} onClick={after(() => { void work.archive(); })} />
      </>}
    >
      {content}
    </MobileSwipeActionsRow>
  );
};

export const MobileDraftRow: React.FC<{
  row: Extract<SessionSidebarRow, { kind: 'draft' }>;
  geometry: MobileTreeGeometry;
}> = ({ row, geometry }) => {
  const { t } = useI18n();
  const actions = useMobileSidebarActions();
  const { draft } = row;
  const { revealed } = useMobileRowSwipe(row.key);
  const selectionModeEnabled = useSessionMultiSelectStore((state) => state.enabled);
  const swipeRevealed = selectionModeEnabled ? false : revealed;
  const { selected, firstLine, attachmentCount, label, open, discard } = useSessionDraftRow(draft, actions.close);
  const projectNamed = useZoneProjectNames();
  const mixedProject = useMixedRowProject(draft.projectId ?? null, row.detailed && row.mixed);
  const branch = useGitBranchLabel(row.detailed ? draft.directory : null);
  const setRevealed = (next: boolean) => useMobileSidebarRowsStore.getState().setRevealed(row.key, next);
  const select = () => {
    if (selectionModeEnabled) {
      if (revealed) setRevealed(false);
      return;
    }
    if (revealed) {
      setRevealed(false);
      return;
    }
    open();
  };
  const pen = <Icon name="edit" className="size-3 shrink-0 text-muted-foreground" />;
  const attachment = firstLine && attachmentCount > 0 ? <Icon name="attachment-2" className="size-3 shrink-0 text-muted-foreground" /> : null;
  const detailed = row.detailed && Boolean(mixedProject || branch || attachment);
  const titleText = (
    <span dir="auto" className={cn('block min-w-0 flex-1 truncate oc-ui-start-align typography-ui-label italic', selected ? MOBILE_ACTIVE_TITLE_CLASS : 'oc-title-rest')}>
      {label}
    </span>
  );
  const ariaLabel = t('sessions.sidebar.draft.openAria', { label });

  return (
    <MobileSwipeActionsRow
      actionsWidth={selectionModeEnabled ? 0 : ROW_ACTION_SLOT_WIDTH}
      revealed={swipeRevealed}
      onRevealedChange={setRevealed}
      dataActiveSession={selected}
      contentClassName={cn('relative flex w-full items-center bg-background transition-colors', selected && MOBILE_ACTIVE_ROW_CLASS)}
      actions={(
        <MobileSwipeAction
          icon="close"
          tone="destructive"
          label={t('sessions.sidebar.draft.discard')}
          revealed={swipeRevealed}
          onClick={() => {
            setRevealed(false);
            discard();
          }}
        />
      )}
    >
      {detailed ? (
        <MobileTwoLineLayout
          indent={geometry.detailedLeft(row.depth)}
          onSelect={select}
          ariaLabel={ariaLabel}
          chevron={null}
          firstLine={titleText}
          secondLine={<>
            {mixedProject ? <MobileProjectIcon project={mixedProject} size="xs" /> : null}
          {mixedProject && projectNamed ? <TimelineProjectName project={mixedProject} separated={false} /> : null}
            {pen}
            {branch ? <span className="block min-w-0 truncate typography-micro">{branch}</span> : null}
            {attachment ? <span className="ms-auto flex shrink-0 items-center">{attachment}</span> : null}
          </>}
        />
      ) : <>
        <MobileSlotMark slotLeft={geometry.slotLeft(row.depth)}>{pen}</MobileSlotMark>
        <button
          type="button"
          className={ONE_LINE_ROW_CLASS}
          style={{ paddingInlineStart: geometry.textLeft(row.depth), touchAction: 'manipulation' }}
          aria-label={ariaLabel}
          onClick={select}
        >
          {titleText}
          {attachment}
        </button>
      </>}
    </MobileSwipeActionsRow>
  );
};

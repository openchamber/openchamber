import React from 'react';
import { toast } from '@/components/ui';
import { Icon } from '@/components/icon/Icon';
import { ArrowsMerge } from '@/components/icons/ArrowsMerge';
import { GuestIcon } from '@/components/layout/GuestRailIcon';
import { SessionAiRenameMenuItem } from '@/components/session/SessionAiRenameMenuItem';
import { SessionReadMenuItem } from '@/components/session/SessionReadMenuItem';
import { openSessionInSidePanel } from '@/components/session/sessionSidePanel';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { useGuestActions } from '@/hooks/useGuestSurfaces';
import { guardGuestPageLeave } from '@/lib/guests/page-dirty';
import { copySessionId, copySessionLink } from '@/lib/sessionClipboard';
import { canUseElectronDesktopIPC, getMiniChatRuntimeArgs, invokeDesktop, isVSCodeRuntime } from '@/lib/desktop';
import { guestSessionActions, type GuestActionEntry } from '@/lib/guests/actions';
import { runGuestSessionAction } from '@/lib/guests/session-action';
import { getChatsRootFromDirectory } from '@/lib/chatDirectories';
import { useI18n } from '@/lib/i18n';
import { traitsOf } from '@/lib/locations/traits';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { MenuAvailability } from '@/components/ui/menu-availability';
import { useMachineActionUnavailable } from '../works/useMachineActionUnavailable';
import { movedToOf } from '@/lib/locations/machine-work-api';
import { useIsGitRepo } from '@/stores/useGitStore';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { useHasPairedMachines } from '@/hooks/useMachines';
import { getMultiRunIdentity } from '@/lib/multirun/identity';
import { useMultiRunMemberIds } from '@/lib/multirun/useMultiRuns';
import type { Session } from '@/lib/opencode/model';
import { getSessionPinList } from '@/lib/sessionPins';
import { isOperatorChildSession } from '@/lib/sessionOperatorChild';
import { getLeadAvatar } from '@/lib/sessionLead';
import { setSessionLead } from '@/sync/session-lead';
import { setSessionWorkstream } from '@/sync/session-workstream-actions';
import { takeOverSession } from '@/sync/session-take-over';
import { getSessionWorkstreamId, resolveWorkstreamId } from '@/lib/workstreams';
import { openManageWorkstreams, requestNewWorkstream } from '../workstreams/workstreamActions';
import { WorkstreamMenu } from '../workstreams/WorkstreamMenu';
import { formatShortcutForDisplay, getEffectiveShortcutCombo } from '@/lib/shortcuts';
import { DEFAULT_PIN_LIST } from '@/lib/sidebarSections';
import { formatDirectoryName } from '@/lib/utils';
import { sidebarOpensVSCodeSessionTabs } from '@/lib/vscodeBootstrap';
import {
  buildSessionTreeMoveMessages,
  requestSessionTreeMove,
  useIsSessionWorktreeMovePending,
} from '@/lib/worktrees/sessionWorktreeMove';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useSessionFoldersStore } from '@/stores/useSessionFoldersStore';
import { useSessionTabsStore } from '@/stores/useSessionTabsStore';
import { useSessionWarmingStore, useSessionWarmUntil } from '@/stores/useSessionWarmingStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionTurnActivity } from '@/sync/global-session-status';
import { setSessionPinList } from '@/sync/session-pins';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useSessionMessageRecordsForExport } from '@/sync/use-sync';
import type { WorktreeMetadata } from '@/types/worktree';
import { SessionMenuItemHint } from '../../SessionMenuItemHint';
import type { SessionMenuSlots } from './sessionMenuSlots';
import { requestNewFolder } from '../folders/newFolderRequest';
import { PinToMenu } from '../sections/PinToMenu';
import {
  getSessionWorktreeMenuState,
  type SessionWorktreeMenuTarget,
  type StartSessionWorktreeMenuLoadArgs,
  type StartSessionWorktreeMenuLoadResult,
} from '../sessionWorktreeMenu';
import type { WorktreePin } from '../types';
import { normalizePath } from '../utils';
import { saveWorktreePin } from '../works/worktreePin';
import { getWorkFolderScope } from './sessionFolderIdentity';
import { isSplitByComputer, useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { machineCheckoutScopesOf as machineCheckoutScopesOfNodes } from '../list/machineProjects';
import { canShowSessionWorktreeMenu, getSessionWorktreeMenuDisabled } from './sessionNodeItemUtils';
import { collectSessionMoveDescendants } from './sessionSubtreeActions';
import { HandToLeadMenu, LeadAppearanceMenuItem } from './HandToLeadMenu';
import { TrackBlockedByPinItem } from './TrackBlockedByPinItem';
import { SessionMachineMoveItems } from './SessionMachineMoveItems';

type SessionMenuWork = {
  inWork: boolean;
  toggle: () => void;
} | 'blocked-by-pin';

export type SessionMenuFolders = {
  ownerKey: string | null;
  projectId: string | null;
  createInline?: (scope: string) => { id: string } | null;
};

type SessionActionsMenuItemsProps = {
  session: Session;
  directory: string | null;
  open: boolean;
  slots: SessionMenuSlots;
  archived: boolean;
  pinned: boolean;
  worktreePin?: WorktreePin;
  work: SessionMenuWork | null;
  projectId: string | null;
  currentWorktree: WorktreeMetadata | null;
  descendants: readonly Session[];
  startWorktreeLoad: ((args: StartSessionWorktreeMenuLoadArgs) => StartSessionWorktreeMenuLoadResult) | null;
  folders: SessionMenuFolders | null;
  touch?: boolean;
  onRename: () => void;
  onExport: () => void;
  onMoveSession: () => void;
  onArchive: () => void;
  onRestore: (() => void) | null;
  onDelete: () => void;
};

export function SessionActionsMenuItems({
  session,
  directory,
  open,
  slots,
  archived,
  pinned,
  worktreePin,
  work,
  projectId,
  currentWorktree,
  descendants,
  startWorktreeLoad,
  folders,
  touch = false,
  onRename,
  onExport,
  onMoveSession,
  onArchive,
  onRestore,
  onDelete,
}: SessionActionsMenuItemsProps): React.ReactNode {
  const { Item, Separator, Sub, SubTrigger, SubContent } = slots;
  const unavailable = useMachineActionUnavailable(directory);
  const { t } = useI18n();
  const vscodeApi = React.useContext(RuntimeAPIContext)?.vscode;
  const isVSCode = React.useMemo(() => isVSCodeRuntime(), []);
  const isElectron = React.useMemo(() => canUseElectronDesktopIPC(), []);
  const sessionTitle = session.title || t('sessions.sidebar.session.untitled');
  const isSubtaskSession = Boolean(session.parentID);
  const isCurrentSession = useSessionUIStore((state) => state.currentSessionId === session.id);
  const shortcutOverrides = useUIStore((state) => state.shortcutOverrides);
  const renameShortcut = formatShortcutForDisplay(getEffectiveShortcutCombo('rename_current_session', shortcutOverrides), '');
  const archiveShortcut = formatShortcutForDisplay(getEffectiveShortcutCombo('archive_current_session', shortcutOverrides), '');
  const isStreaming = useSessionTurnActivity(session.id) !== null;
  const hasMachines = useHasPairedMachines();
  const directoryIsRepo = useIsGitRepo(directory || null);
  const isMovingToWorktree = useIsSessionWorktreeMovePending(session.id);
  const inLiveRun = useMultiRunMemberIds(session.id).length > 0;
  const multiRunKey = React.useMemo(() => (inLiveRun ? getMultiRunIdentity(session)?.key ?? null : null), [inLiveRun, session]);

  const perSessionWarming = useSessionWarmingStore((state) => state.enabled);
  const isWarmed = useSessionWarmUntil(session.id) !== undefined;
  const canKeepWarm = perSessionWarming && !archived && !isSubtaskSession
    && Boolean(directory) && traitsOf(directory).warming;
  const toggleSessionWarm = async () => {
    if (!directory) return;
    try {
      await useSessionWarmingStore.getState().setSessionWarm(session.id, directory, !isWarmed);
    } catch {
      toast.error(t('sessions.warming.toggleFailed'));
    }
  };

  const takeOver = () => {
    void takeOverSession(session.id, directory).catch(() => toast.error(t('sessions.sidebar.session.takeOver.failed')));
  };

  const workstreams = useSessionDisplayStore((state) => state.workstreams);
  const currentWorkstreamId = resolveWorkstreamId(workstreams, getSessionWorkstreamId(session));
  const workstreamTarget = directory ?? session.directory ?? null;
  const assignWorkstream = (workstreamId: string | null) => {
    if (!workstreamTarget) return;
    void setSessionWorkstream(session.id, workstreamTarget, workstreamId)
      .catch(() => toast.error(t('sessions.sidebar.workstream.assignFailed')));
  };
  const leadAvatar = getLeadAvatar(session);
  const isLead = leadAvatar !== null;
  const canLead = !isVSCode && !archived && !isSubtaskSession && !isOperatorChildSession(session);
  const toggleLead = () => {
    void setSessionLead(session.id, directory, !isLead).catch(() => toast.error(t('sessions.sidebar.session.lead.failed')));
  };

  const loadExportRecords = useSessionMessageRecordsForExport();
  const project = useProjectsStore((state) => state.projects.find((entry) => entry.id === projectId) ?? null);
  const projectPath = project?.path ?? null;
  const guestActionEntries = useGuestActions([directory, projectPath]);
  const guestSessionActionEntries = React.useMemo(() => guestSessionActions(guestActionEntries, isCurrentSession), [guestActionEntries, isCurrentSession]);
  const runGuestAction = (entry: GuestActionEntry) => {
    void runGuestSessionAction({
      entry,
      t,
      session: { id: session.id, title: session.title, directory },
      loadRecords: () => (directory
        ? loadExportRecords({ directory, sessionID: session.id }).catch(() => null)
        : Promise.resolve(null)),
      onLoadFailed: () => toast.error(t('sessions.sidebar.session.export.failedLoadHistory')),
    });
  };

  const openMiniChatWindow = () => {
    if (!directory) return;
    void invokeDesktop('desktop_open_session_mini_chat_window', {
      sessionId: session.id,
      directory,
      ...getMiniChatRuntimeArgs(),
    }).catch((error) => {
      console.warn('[session-menu] failed to open mini chat window', error);
    });
  };

  const sessionTabsEnabled = useUIStore((state) => state.sessionTabsEnabled);
  const hasKeptTab = useSessionTabsStore((state) => state.tabIds.includes(session.id) && state.previewTabId !== session.id);
  const canOpenInNewTab = !isVSCode && !archived && sessionTabsEnabled && !hasKeptTab;
  const openInNewTab = () => {
    guardGuestPageLeave(() => {
      useUIStore.getState().closeMainSurfaces();
      useSessionTabsStore.getState().pinTab(session.id);
      if (!isCurrentSession) useSessionUIStore.getState().setCurrentSession(session.id, directory);
    });
  };

  const [worktreeTargets, setWorktreeTargets] = React.useState<SessionWorktreeMenuTarget[]>([]);
  const [worktreeTargetsLoadFailed, setWorktreeTargetsLoadFailed] = React.useState(false);
  const worktreeSubmenuOpenRef = React.useRef(false);
  const worktreeLoadSequenceRef = React.useRef(0);
  const handleWorktreeSubmenuOpenChange = (submenuOpen: boolean) => {
    worktreeSubmenuOpenRef.current = submenuOpen;
    worktreeLoadSequenceRef.current += 1;
    const loadSequence = worktreeLoadSequenceRef.current;
    if (!submenuOpen || !startWorktreeLoad) {
      setWorktreeTargetsLoadFailed(false);
      return;
    }
    const load = startWorktreeLoad({ projectId, sourceDirectory: directory, currentWorktree });
    setWorktreeTargets(load.cachedTargets);
    setWorktreeTargetsLoadFailed(false);
    void load.refreshTargets
      .then((freshTargets) => {
        if (!worktreeSubmenuOpenRef.current || worktreeLoadSequenceRef.current !== loadSequence) return;
        setWorktreeTargets(freshTargets);
        setWorktreeTargetsLoadFailed(false);
      })
      .catch(() => {
        if (!worktreeSubmenuOpenRef.current || worktreeLoadSequenceRef.current !== loadSequence) return;
        setWorktreeTargetsLoadFailed(true);
      });
  };

  const getFoldersForScope = useSessionFoldersStore((state) => state.getFoldersForScope);
  const getSessionFolderId = useSessionFoldersStore((state) => state.getSessionFolderId);
  const removeSessionFromFolder = useSessionFoldersStore((state) => state.removeSessionFromFolder);
  const addSessionToFolder = useSessionFoldersStore((state) => state.addSessionToFolder);

  const renderMoveMenu = (canMoveToProject: boolean, canMoveToWorktree: boolean, machineSource: string | null) => {
    const isWorktreeMenuDisabled = getSessionWorktreeMenuDisabled({ sessionDirectory: directory, isStreaming, isMovingToWorktree });
    const worktreeMenuState = getSessionWorktreeMenuState({ targets: worktreeTargets, loadFailed: worktreeTargetsLoadFailed });
    const worktreeSubTrigger = (
      <SubTrigger
        disabled={isWorktreeMenuDisabled}
        className="w-full [&>svg]:me-1"
        data-session-worktree-submenu-trigger={session.id}
      >
        <Icon name="folder-shared" className="me-1 h-4 w-4" />
        {t('sessions.sidebar.session.menu.moveTo')}
      </SubTrigger>
    );
    const worktreeMenuHint = isMovingToWorktree
      ? t('sessions.sidebar.session.moveToWorktree.tooltipMoving')
      : isStreaming
        ? t('sessions.sidebar.session.moveToWorktree.tooltipBusy')
        : null;
    const moveTree = (request: { kind: 'existing'; destination: WorktreeMetadata } | { kind: 'quick' }) => {
      if (!directory) return;
      const common = {
        root: session,
        descendants: collectSessionMoveDescendants(session, descendants),
        sourceDirectory: directory,
      };
      if (request.kind === 'existing') {
        requestSessionTreeMove({
          ...common,
          kind: 'existing',
          destination: request.destination,
          messages: buildSessionTreeMoveMessages(t, {
            success: 'sessions.sidebar.session.moveToWorktree.existingSuccess',
            failure: 'sessions.sidebar.session.moveToWorktree.existingFailed',
          }),
        });
        return;
      }
      requestSessionTreeMove({
        ...common,
        kind: 'quick',
        messages: buildSessionTreeMoveMessages(t, {
          success: 'sessions.sidebar.session.moveToWorktree.success',
          failure: 'sessions.sidebar.session.moveToWorktree.failed',
        }),
      });
    };
    return (
      <Sub onOpenChange={canMoveToWorktree ? handleWorktreeSubmenuOpenChange : undefined}>
        {worktreeMenuHint
          ? <SessionMenuItemHint hint={worktreeMenuHint}>{worktreeSubTrigger}</SessionMenuItemHint>
          : worktreeSubTrigger}
        <SubContent className="min-w-[220px]" data-session-worktree-submenu={session.id}>
          {canMoveToProject ? <>
            <SessionMenuItemHint hint={t('sessions.moveSession.hint')}>
              <Item onClick={onMoveSession} className="[&>svg]:me-1">
                <Icon name="folder-received" className="me-1 h-4 w-4" />
                {t('sessions.sidebar.session.menu.moveToAnotherProject')}
              </Item>
            </SessionMenuItemHint>
            {canMoveToWorktree && <Separator />}
          </> : null}
          {canMoveToWorktree && worktreeTargets.map((target) => {
            const targetPath = normalizePath(target.metadata.path ?? null) ?? target.metadata.path;
            const itemLabel = target.isPrimary
              ? t('sessions.sidebar.session.moveToWorktree.main')
              : (target.metadata.label || target.metadata.branch || target.metadata.name || target.metadata.path);
            const isDisabled = target.isCurrent || target.metadata.worktreeStatus !== 'ready';
            return (
              <Item
                key={targetPath}
                disabled={isDisabled}
                title={target.metadata.path}
                data-session-worktree-target={targetPath}
                onClick={() => {
                  if (isDisabled) return;
                  moveTree({ kind: 'existing', destination: target.metadata });
                }}
              >
                <span className="flex min-w-0 flex-1 items-center gap-1 truncate">
                  <span className="truncate">{itemLabel}</span>
                  {target.isCurrent ? <span className="sr-only">{t('sessions.sidebar.session.moveToWorktree.current')}</span> : null}
                </span>
                {target.isCurrent ? <Icon name="check" className="ms-2 h-3.5 w-3.5 flex-shrink-0 text-foreground" aria-hidden="true" /> : null}
              </Item>
            );
          })}
          {canMoveToWorktree && worktreeMenuState.refreshState === 'error' ? (
            <Item disabled data-session-worktree-refresh-state="error" className="py-0.5 text-muted-foreground typography-micro">
              {t('sessions.sidebar.session.moveToWorktree.loadFailed')}
            </Item>
          ) : null}
          {canMoveToWorktree && worktreeTargets.length > 0 && <Separator />}
          {canMoveToWorktree && worktreeMenuState.showNewWorktreeAction ? (
            <Item
              disabled={isWorktreeMenuDisabled}
              data-session-worktree-new-action="true"
              onClick={() => {
                if (!isWorktreeMenuDisabled) moveTree({ kind: 'quick' });
              }}
              className="[&>svg]:me-1"
            >
              <Icon name="add" className="me-1 h-4 w-4" />
              {t('sessions.sidebar.session.menu.newWorktree')}
            </Item>
          ) : null}
          {machineSource && <SessionMachineMoveItems Item={Item} directory={machineSource} source={nodeIdOfLocation(directory)} projectLabel={project?.label?.trim() || formatDirectoryName(machineSource, null) || machineSource} sessionId={session.id} title={sessionTitle} />}
        </SubContent>
      </Sub>
    );
  };

  const renderFolderMenu = (placement: SessionMenuFolders, sessionDirectory: string) => {
    const workScope = getWorkFolderScope(placement.ownerKey);
    const display = useSessionDisplayStore.getState();
    const scopes: string[] = [];
    let machineScopes: string[] = [];
    const pushScope = (candidate: string | null | undefined) => {
      const normalized = normalizePath(candidate ?? null);
      if (normalized && !scopes.includes(normalized)) scopes.push(normalized);
    };
    const project = placement.projectId && !isVSCode
      ? useProjectsStore.getState().projects.find((entry) => entry.id === placement.projectId)
      : undefined;
    const projectRoot = normalizePath(project?.path ?? null);
    if (workScope) pushScope(workScope);
    else if (projectRoot) {
      pushScope(projectRoot);
      if (!display.showOtherMachines || !isSplitByComputer(display)) {
        machineScopes = machineCheckoutScopesOfNodes(useNodesStore.getState().nodes, useProjectsStore.getState().projects.map((entry) => entry.path), projectRoot);
        if (display.showOtherMachines) machineScopes.forEach(pushScope);
      }
    } else {
      pushScope(getChatsRootFromDirectory(sessionDirectory));
      pushScope(sessionDirectory);
    }
    const offeredScopes = [...scopes];
    machineScopes.forEach(pushScope);
    pushScope(projectRoot);
    pushScope(sessionDirectory);
    if (projectRoot) {
      (useSessionUIStore.getState().availableWorktreesByProject.get(projectRoot) ?? [])
        .forEach((worktree) => pushScope(worktree.path));
    }
    const allEntries = scopes.flatMap((scope) =>
      getFoldersForScope(scope).map((folder) => ({ scope, folder })));
    const currentEntry = allEntries.find(({ scope, folder }) =>
      getSessionFolderId(scope, session.id) === folder.id) ?? null;
    const folderEntries = allEntries.filter((entry) => offeredScopes.includes(entry.scope)
      || (entry === currentEntry && (display.showOtherMachines || nodeIdOfLocation(entry.scope) === null)));
    const defaultScope = offeredScopes[0] ?? sessionDirectory;
    const fileInNewFolder = (folderId: string): void => {
      for (const scope of scopes) {
        if (scope !== defaultScope) removeSessionFromFolder(scope, session.id);
      }
      addSessionToFolder(defaultScope, folderId, session.id);
    };
    if (workScope && folderEntries.length === 0) return null;
    return (
      <>
        <Sub>
          <SessionMenuItemHint hint={t('sessions.sidebar.session.menuHint.moveToFolder')}>
            <SubTrigger className="[&>svg]:me-1"><Icon name="folder" className="h-4 w-4" />{t('sessions.sidebar.folders.moveToFolder')}</SubTrigger>
          </SessionMenuItemHint>
          <SubContent className="min-w-[180px]">
            {folderEntries.length === 0 ? (
              <Item disabled className="text-muted-foreground">{t('sessions.sidebar.folders.none')}</Item>
            ) : (
              folderEntries.map(({ scope, folder }) => {
                const isCurrent = currentEntry?.folder.id === folder.id;
                return (
                  <Item key={folder.id} onClick={() => {
                    if (isCurrent) {
                      removeSessionFromFolder(scope, session.id);
                      return;
                    }
                    for (const candidateScope of scopes) {
                      if (candidateScope !== scope) removeSessionFromFolder(candidateScope, session.id);
                    }
                    addSessionToFolder(scope, folder.id, session.id);
                  }}>
                    <span dir="auto" className="oc-ui-start-align flex-1 truncate">{folder.name}</span>
                    {isCurrent ? <Icon name="check" className="ms-2 h-3.5 w-3.5 text-foreground flex-shrink-0" /> : null}
                  </Item>
                );
              })
            )}
            {!workScope ? <>
              <Separator />
              <Item onClick={() => {
                if (!placement.createInline) {
                  requestNewFolder({
                    projectLabel: project?.label?.trim() || (project ? formatDirectoryName(project.path, null) : null),
                    create: (name) => fileInNewFolder(useSessionFoldersStore.getState().createFolder(defaultScope, name).id),
                  });
                  return;
                }
                const newFolder = placement.createInline(defaultScope);
                if (newFolder) fileInNewFolder(newFolder.id);
              }}>
                <Icon name="add" className="me-1 h-4 w-4" />
                {t('sessions.sidebar.folders.newFolderEllipsis')}
              </Item>
            </> : null}
            {currentEntry ? (
              <Item onClick={() => { removeSessionFromFolder(currentEntry.scope, session.id); }} className="text-destructive focus:text-destructive">
                <Icon name="close" className="me-1 h-4 w-4" />
                {t('sessions.sidebar.folders.removeFromFolder')}
              </Item>
            ) : null}
          </SubContent>
        </Sub>
      </>
    );
  };

  const canMoveToWorktree = Boolean(startWorktreeLoad)
    && canShowSessionWorktreeMenu({ isSubtaskSession, archivedBucket: archived, isVSCode, sessionDirectory: directory });
  const canMoveToProject = !isSubtaskSession && !archived && !isVSCode && Boolean(directory) && !traitsOf(directory).isolated;
  const canMoveToMachine = hasMachines && !isSubtaskSession && !archived && !isVSCode && Boolean(directory) && !traitsOf(directory).isolated
    && movedToOf(session.metadata, session.id) === null && directoryIsRepo !== false;
  const machineSource = canMoveToMachine ? projectPath ?? currentWorktree?.projectDirectory ?? directory : null;

  const openTargets = [
    canOpenInNewTab ? {
      key: 'new-tab',
      icon: <Icon name="add" className="me-1 h-4 w-4" />,
      label: t('sessions.sidebar.session.menu.openInNewTabTarget'),
      targetLabel: t('sessions.sidebar.session.menu.openInNewTabTarget'),
      hint: t('sessions.sidebar.session.menuHint.openInNewTab'),
      disabled: false,
      run: openInNewTab,
    } : null,
    !isVSCode ? {
      key: 'side-panel',
      icon: <Icon name="chat-4" className="me-1 h-4 w-4" />,
      label: t('sessions.sidebar.session.menu.openInSidePanel'),
      targetLabel: t('sessions.sidebar.session.menu.openInSidePanelTarget'),
      hint: t('sessions.sidebar.session.menuHint.openInSidePanel'),
      disabled: !directory,
      run: () => { if (directory) openSessionInSidePanel(session.id, directory, sessionTitle); },
    } : null,
    isElectron ? {
      key: 'mini-chat',
      icon: <Icon name="picture-in-picture-2" className="me-1 h-4 w-4" />,
      label: t('sessions.sidebar.session.menu.openMiniChatWindow'),
      targetLabel: t('sessions.sidebar.session.menu.openInMiniChatTarget'),
      hint: t('sessions.sidebar.session.menuHint.openMiniChatWindow'),
      disabled: !directory,
      run: openMiniChatWindow,
    } : null,
    multiRunKey ? {
      key: 'run-overview',
      icon: <ArrowsMerge className="me-1 h-4 w-4" />,
      label: t('sessions.sidebar.session.menu.openRunOverview'),
      targetLabel: t('sessions.sidebar.session.menu.openInRunOverviewTarget'),
      hint: t('sessions.sidebar.session.menuHint.openRunOverview'),
      disabled: false,
      run: () => {
        if (vscodeApi && sidebarOpensVSCodeSessionTabs()) {
          void vscodeApi.executeCommand('openchamber.openSessionInEditor', session.id, sessionTitle, { runKey: multiRunKey });
        } else {
          useUIStore.getState().setRunOverviewKey(multiRunKey);
        }
      },
    } : null,
  ].filter((target) => target !== null);
  const renderOpenTarget = (target: (typeof openTargets)[number], inSubmenu: boolean) => (
    <SessionMenuItemHint key={target.key} hint={target.hint}>
      <Item disabled={target.disabled} onClick={target.run} className="[&>svg]:me-1">
        {target.icon}
        <span className="truncate">{inSubmenu ? target.targetLabel : target.label}</span>
      </Item>
    </SessionMenuItemHint>
  );

  const exportMarkdownItem = (inSubmenu: boolean) => (
    <SessionMenuItemHint hint={t('sessions.sidebar.session.menuHint.exportMarkdown')}>
      <Item onClick={onExport} className="[&>svg]:me-1">
        <Icon name="download" className="me-1 h-4 w-4" />
        {inSubmenu ? t('sessions.sidebar.session.menu.exportMarkdownFile') : t('sessions.sidebar.session.menu.exportMarkdown')}
      </Item>
    </SessionMenuItemHint>
  );

  return (
    <MenuAvailability reason={unavailable}>
      {openTargets.length > 1 ? (
        <Sub>
          <SubTrigger className="[&>svg]:me-1">
            <Icon name="external-link" className="me-1 h-4 w-4" />
            {t('sessions.sidebar.session.menu.openIn')}
          </SubTrigger>
          <SubContent className="min-w-[180px]">
            {openTargets.map((target) => renderOpenTarget(target, true))}
          </SubContent>
        </Sub>
      ) : openTargets.map((target) => renderOpenTarget(target, false))}
      {openTargets.length > 0 ? <Separator /> : null}

      <SessionMenuItemHint hint={t('sessions.sidebar.session.menuHint.rename')}>
        <Item onClick={onRename} className="[&>svg]:me-1">
          <Icon name="pencil-ai" className="me-1 h-4 w-4" />
          {t('sessions.sidebar.session.menu.rename')}
          {isCurrentSession && renameShortcut ? <span className="ms-auto ps-3 typography-meta text-muted-foreground">{renameShortcut}</span> : null}
        </Item>
      </SessionMenuItemHint>
      <SessionAiRenameMenuItem sessionID={session.id} directory={directory} open={open} Item={Item} />
      <Separator />

      {work === 'blocked-by-pin' ? <TrackBlockedByPinItem Item={Item} touch={touch} /> : work ? (
        <SessionMenuItemHint hint={work.inWork ? t('sessions.sidebar.session.menuHint.markDone') : t('sessions.sidebar.session.menuHint.track')}>
          <Item onClick={work.toggle} className="[&>svg]:me-1">
            <Icon name={work.inWork ? 'check' : 'eye'} className="me-1 h-4 w-4" />
            {work.inWork ? t('sessions.sidebar.session.work.markDone') : t('sessions.sidebar.session.work.track')}
          </Item>
        </SessionMenuItemHint>
      ) : null}
      {!archived && isOperatorChildSession(session) ? (
        <SessionMenuItemHint hint={t('sessions.sidebar.session.menuHint.takeOver')}>
          <Item onClick={takeOver} className="[&>svg]:me-1" data-session-take-over={session.id}>
            <Icon name="user" className="me-1 h-4 w-4" />
            {t('sessions.sidebar.session.menu.takeOver')}
          </Item>
        </SessionMenuItemHint>
      ) : null}
      {canLead ? (
        <SessionMenuItemHint hint={isLead ? t('sessions.sidebar.session.menuHint.stopLead') : t('sessions.sidebar.session.menuHint.makeLead')}>
          <Item onClick={toggleLead} className="[&>svg]:me-1">
            <Icon name="lead" className="me-1 h-4 w-4" />
            {isLead ? t('sessions.sidebar.session.menu.stopLead') : t('sessions.sidebar.session.menu.makeLead')}
          </Item>
        </SessionMenuItemHint>
      ) : null}
      {canLead && leadAvatar ? <LeadAppearanceMenuItem session={session} avatar={leadAvatar} Item={Item} /> : null}
      {open && canLead && !isLead ? <HandToLeadMenu session={session} projectId={projectId} slots={slots} /> : null}
      <PinToMenu
        slots={slots}
        current={pinned ? getSessionPinList(session) ?? DEFAULT_PIN_LIST : null}
        triggerClassName="[&>svg]:me-1"
        itemClassName="[&>svg]:me-1"
        onPin={(list) => {
          if (!directory) return;
          setSessionPinList({ directory, sessionId: session.id }, true, list)
            .catch(() => toast.error(t('sessions.sidebar.session.pin.pinFailed')));
        }}
        onUnpin={() => {
          if (!directory) return;
          setSessionPinList({ directory, sessionId: session.id }, false, null)
            .catch(() => toast.error(t('sessions.sidebar.session.pin.unpinFailed')));
        }}
      />
      {!isSubtaskSession ? (
        <WorkstreamMenu
          slots={slots}
          current={currentWorkstreamId}
          triggerClassName="[&>svg]:me-1"
          itemClassName="[&>svg]:me-1"
          onSelect={assignWorkstream}
          onLeave={() => assignWorkstream(null)}
          onNew={() => requestNewWorkstream(workstreamTarget ? { directory: workstreamTarget, sessionId: session.id } : null)}
          onManage={openManageWorkstreams}
        />
      ) : null}
      {worktreePin ? (
        <PinToMenu
          slots={slots}
          label={t('sessions.sidebar.work.menu.pinWorktreeTo')}
          unpinLabel={t('sessions.sidebar.work.menu.unpinWorktree')}
          current={worktreePin.list}
          triggerClassName="[&>svg]:me-1"
          itemClassName="[&>svg]:me-1"
          onPin={(list) => { void saveWorktreePin(worktreePin.directory, true, list, t); }}
          onUnpin={() => { void saveWorktreePin(worktreePin.directory, false, null, t); }}
        />
      ) : null}
      {directory && !archived && folders ? renderFolderMenu(folders, directory) : null}
      <SessionReadMenuItem sessionId={session.id} Item={Item} className="[&>svg]:me-1" iconClassName="me-1 h-4 w-4" showShortcut={!touch} />
      {canKeepWarm ? (
        <SessionMenuItemHint hint={isWarmed ? t('sessions.sidebar.session.menuHint.stopWarm') : t('sessions.sidebar.session.menuHint.keepWarm')}>
          <Item onClick={() => { void toggleSessionWarm(); }} className="[&>svg]:me-1">
            <Icon name={isWarmed ? 'fire-fill' : 'fire'} className="me-1 h-4 w-4" />
            {isWarmed ? t('sessions.sidebar.session.menu.stopWarm') : t('sessions.sidebar.session.menu.keepWarm')}
          </Item>
        </SessionMenuItemHint>
      ) : null}
      {canMoveToWorktree || machineSource ? renderMoveMenu(canMoveToProject, canMoveToWorktree, machineSource) : canMoveToProject ? (
        <SessionMenuItemHint hint={isStreaming ? t('sessions.sidebar.session.moveToWorktree.tooltipBusy') : t('sessions.moveSession.hint')}>
          <span className="block">
            <Item disabled={isStreaming || isMovingToWorktree} onClick={onMoveSession} className="w-full [&>svg]:me-1">
              <Icon name="folder-received" className="me-1 h-4 w-4" />
              {t('sessions.moveSession.menu')}
            </Item>
          </span>
        </SessionMenuItemHint>
      ) : null}
      <Separator />

      {guestSessionActionEntries.length > 0 ? (
        <Sub>
          <SubTrigger className="[&>svg]:me-1">
            <Icon name="download" className="me-1 h-4 w-4" />
            {t('sessions.sidebar.session.menu.export')}
          </SubTrigger>
          <SubContent className="min-w-[180px]">
            {exportMarkdownItem(true)}
            {guestSessionActionEntries.map((entry) => (
              <Item key={`${entry.guest.id}:${entry.action.id}`} onClick={() => runGuestAction(entry)} className="[&>svg]:me-1">
                <GuestIcon icon={entry.icon} iconSrc={entry.iconSrc} className="me-1 size-4" />
                {entry.action.label}
              </Item>
            ))}
          </SubContent>
        </Sub>
      ) : exportMarkdownItem(false)}
      <SessionMenuItemHint hint={t('sessions.sidebar.session.menuHint.copyId')}>
        <Item onClick={() => { void copySessionId(session.id, t); }} className="[&>svg]:me-1">
          <Icon name="file-copy" className="me-1 h-4 w-4" />
          {t('sessions.sidebar.session.menu.copyId')}
        </Item>
      </SessionMenuItemHint>
      {!isVSCode ? (
        <SessionMenuItemHint hint={t('sessions.sidebar.session.menuHint.copySessionLink')}>
          <Item onClick={() => { void copySessionLink(session.id, t); }} className="[&>svg]:me-1">
            <Icon name="link" className="me-1 h-4 w-4" />
            {t('sessions.sidebar.session.menu.copySessionLink')}
          </Item>
        </SessionMenuItemHint>
      ) : null}
      <Separator />

      {!archived ? (
        <SessionMenuItemHint hint={t('sessions.sidebar.session.menuHint.archive')}>
          <Item className="[&>svg]:me-1" onClick={onArchive}>
            <Icon name="inbox-archive" className="me-1 h-4 w-4" />
            {t('sessions.sidebar.bulkActions.archive')}
            {isCurrentSession && archiveShortcut ? <span className="ms-auto ps-3 typography-meta text-muted-foreground">{archiveShortcut}</span> : null}
          </Item>
        </SessionMenuItemHint>
      ) : null}
      {archived && onRestore ? (
        <SessionMenuItemHint hint={t('sessions.sidebar.session.menuHint.restore')}>
          <Item className="[&>svg]:me-1" onClick={onRestore}>
            <Icon name="inbox-unarchive" className="me-1 h-4 w-4" />
            {t('sessions.sidebar.bulkActions.restore')}
          </Item>
        </SessionMenuItemHint>
      ) : null}
      <SessionMenuItemHint hint={t('sessions.sidebar.session.menuHint.delete')}>
        <Item className="text-destructive focus:text-destructive [&>svg]:me-1" onClick={onDelete}>
          <Icon name="delete-bin" className="me-1 h-4 w-4" />
          {t('sessions.sidebar.bulkActions.delete')}
        </Item>
      </SessionMenuItemHint>
    </MenuAvailability>
  );
}

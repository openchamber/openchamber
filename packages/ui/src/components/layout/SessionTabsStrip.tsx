import React from 'react';
import { createPortal } from 'react-dom';
import { SessionTabGlyph } from './SessionTabGlyph';
import { TooltipLabelWithShortcut } from '@/components/ui/action-toolbar';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { scrollTabsWithWheel } from '@/components/ui/tab-strip-wheel';
import { formatShortcutForDisplay, getEffectiveShortcutCombo, getEffectiveShortcutPrefix, UNASSIGNED_SHORTCUT } from '@/lib/shortcuts';
import { collectSessionAndAncestorIds, useSessionTurnActivity } from '@/sync/global-session-status';
import { useGlobalBlockingRequestsStore } from '@/sync/global-blocking-requests';
import { PendingRequestIcon } from '@/components/session/PendingRequestIcon';
import { SessionActivityIndicator } from '@/components/session/SessionActivityIndicator';
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type Modifier,
} from '@dnd-kit/core';
import {
  SortableContext,
  horizontalListSortingStrategy,
  verticalListSortingStrategy,
  rectSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS as DndCSS } from '@dnd-kit/utilities';
import { ContextMenu } from '@base-ui/react/context-menu';
import { ContextMenu as ContextMenuRoot, ContextMenuContent } from '@/components/ui/context-menu';
import type { Session } from '@/lib/opencode/model';

import { contextSessionMenuSlots, type SessionMenuSlots } from '@/components/session/sidebar/sessions/sessionMenuSlots';
import { Icon } from '@/components/icon/Icon';
import { cn } from '@/lib/utils';
import { isRightToLeft, useI18n } from '@/lib/i18n';
import { GLOBAL_SESSION_TAB_SCOPE, useSessionTabsStore } from '@/stores/useSessionTabsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { sessionTabChatsScope, sessionTabScopeFor, sessionTabSeedFor } from '@/lib/sessionTabScope';
import { activateSessionTabByIndex, closeSessionTabAndActivateNeighbour } from '@/lib/sessionTabs';
import { registerCloseTabTarget } from '@/lib/closeTabTarget';
import { isDesktopShell, isVSCodeRuntime } from '@/lib/desktop';
import { toggleSessionRead } from '@/components/session/sessionReadActions';
import { openSessionInSidePanel } from '@/components/session/sessionSidePanel';
import { useGlobalSessionsStore, resolveGlobalSessionDirectory } from '@/stores/useGlobalSessionsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useWithoutPendingRemovals } from '@/sync/session-optimistic-edits';
import { useSessionDraftsStore } from '@/stores/useSessionDraftsStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useSessionMarkedUnread, useSessionUnread } from '@/sync/session-unread';
import { getLeadAvatar } from '@/lib/sessionLead';
import { LeadAvatarIcon } from '@/components/session/LeadAvatarIcon';
import { useIsSessionAiRenamePending } from '@/sync/use-session-ai-rename';
import { useMultiRunMemberIds } from '@/lib/multirun/useMultiRuns';
import { SessionProjectIcon } from './SessionProjectIcon';
import { SESSION_TAB_EDGE_FADE_PX, sessionTabRevealDelta } from './sessionTabReveal';

const restrictToXAxis: Modifier = ({ transform }) => ({ ...transform, y: 0 });
const restrictToYAxis: Modifier = ({ transform }) => ({ ...transform, x: 0 });

type SessionTab = { id: string; session: Session };

export type SessionTabMenuArgs = {
  session: Session;
  open: boolean;
  isActive: boolean;
  select: () => void;
  closeOtherTabs: () => void;
  components: SessionMenuSlots;
};

const PendingRequestMark: React.FC<{ kind: 'permission' | 'form' }> = ({ kind }) => {
  const { t } = useI18n();
  return (
    <span
      className="ms-1.5 inline-flex shrink-0 items-center text-status-warning"
      aria-label={t(kind === 'permission'
        ? 'sessions.sidebar.session.status.permissionRequired'
        : 'sessions.sidebar.session.status.questionPending')}
    >
      <PendingRequestIcon kind={kind} />
    </span>
  );
};

const SessionTabItem: React.FC<{
  tab: SessionTab;
  tabNumber: number;
  vertical: boolean;
  isActive: boolean;
  isPreview: boolean;
  suppressControls: boolean;
  onSelect: (tab: SessionTab) => void;
  onPin: (id: string) => void;
  onClose: (id: string) => void;
  renderMenu: (args: SessionTabMenuArgs) => React.ReactNode;
  closeOtherTabs: (id: string) => void;
  onMenuOpenChangeComplete?: (open: boolean) => void;
  menuReturnsFocus?: () => boolean;
  children?: React.ReactNode;
}> = ({ tab, tabNumber, vertical, isActive, isPreview, suppressControls, onSelect, onPin, onClose, renderMenu, closeOtherTabs, onMenuOpenChangeComplete, menuReturnsFocus, children }) => {
  const { t } = useI18n();
  const shortcutOverrides = useUIStore((state) => state.shortcutOverrides);
  const tabPrefix = getEffectiveShortcutPrefix('switch_session_tab', shortcutOverrides);
  const tabShortcut = tabPrefix && tabPrefix !== UNASSIGNED_SHORTCUT && tabNumber <= 9
    ? formatShortcutForDisplay(`${tabPrefix}+${tabNumber}`)
    : undefined;
  const [contextMenuOpen, setContextMenuOpen] = React.useState(false);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: tab.id });

  const title = tab.session.title?.trim() || t('sessions.sidebar.session.untitled');

  const isAiRenaming = useIsSessionAiRenamePending(tab.id, resolveGlobalSessionDirectory(tab.session));
  const turnActivity = useSessionTurnActivity(tab.id);
  const isStreaming = turnActivity !== null;
  const isFailed = !isStreaming && tab.session.outcome === 'failed';
  const pendingRequest = useGlobalBlockingRequestsStore(React.useCallback((state): 'permission' | 'form' | null => {
    let result: 'permission' | 'form' | null = null;
    for (const [sessionId, pending] of state.bySession) {
      if (sessionId !== tab.id && !collectSessionAndAncestorIds(sessionId).includes(tab.id)) continue;
      if (pending.permissions.length > 0) return 'permission';
      if (pending.forms.length > 0 || pending.pages.length > 0) result = 'form';
    }
    return result;
  }, [tab.id]));
  const isUnread = useSessionUnread(tab.id);
  const markedUnread = useSessionMarkedUnread(tab.id);
  const showUnread = isUnread && (!isActive || markedUnread) && !isStreaming;
  const showDot = isStreaming || isFailed || showUnread;
  const glyphLabel = !vertical ? undefined : pendingRequest === 'permission'
    ? t('sessions.sidebar.session.status.permissionRequired')
    : pendingRequest === 'form' ? t('sessions.sidebar.session.status.questionPending')
      : turnActivity === 'running' ? t('sessions.sidebar.session.status.active') : undefined;
  const leadAvatar = getLeadAvatar(tab.session);

  const menuArgs: SessionTabMenuArgs = {
    session: tab.session,
    open: contextMenuOpen,
    isActive,
    select: () => onSelect(tab),
    closeOtherTabs: () => closeOtherTabs(tab.id),
    components: contextSessionMenuSlots,
  };

  return (
    <div
      ref={setNodeRef}
      style={{ transform: DndCSS.Translate.toString(transform), transition }}
      className={cn('app-region-no-drag session-tab-slot flex shrink-0', vertical ? 'h-8 w-full touch-pan-y' : 'h-7 w-44 touch-none', isDragging && 'z-10 opacity-60')}
      data-active={isActive ? 'true' : 'false'}
      data-session-tab={tab.id}
      {...(isActive ? { 'data-active-session-tab': true } : {})}
      {...attributes}
      {...listeners}
    >
      <ContextMenuRoot
        open={contextMenuOpen}
        onOpenChange={setContextMenuOpen}
        onOpenChangeComplete={(open) => onMenuOpenChangeComplete?.(open)}
      >
        <Tooltip>
        <TooltipTrigger asChild>
        <ContextMenu.Trigger
              render={(triggerProps) => (
                <div
                  {...triggerProps}
                  role="tab"
                  aria-selected={isActive}
                  aria-label={vertical ? title : undefined}
                  aria-description={vertical && isAiRenaming ? [glyphLabel, t('sessions.aiRename.generating')].filter(Boolean).join('. ') : glyphLabel}
                  tabIndex={isActive ? undefined : 0}
                  onClick={(event) => {
                    if (event.altKey) {
                      toggleSessionRead(tab.id, isUnread, t);
                      return;
                    }
                    const directory = resolveGlobalSessionDirectory(tab.session);
                    if (event.shiftKey && directory && !isVSCodeRuntime()) {
                      openSessionInSidePanel(tab.id, directory, title);
                      return;
                    }
                    if (!isActive) onSelect(tab);
                  }}
                  onDoubleClick={isPreview ? () => onPin(tab.id) : undefined}
                  onKeyDown={isActive ? undefined : (event) => {
                    if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                      event.preventDefault();
                      onSelect(tab);
                    }
                  }}
                  onAuxClick={(event) => {
                    if (event.button === 1) {
                      event.preventDefault();
                      onClose(tab.id);
                    }
                  }}
                  className={cn(
                    'session-tab group/session-tab relative flex h-7 w-full min-w-0 select-none items-center rounded-md px-2',
                    vertical && 'h-8 pe-7 ps-1',
                    isActive
                      ? 'bg-interactive-selection text-interactive-selection-foreground'
                      : 'cursor-pointer text-muted-foreground hover:bg-interactive-hover hover:text-foreground',
                  )}
                >
                  <div className="flex min-w-0 flex-1 items-center">
                    <span data-rail-icon="" className={cn('me-1.5 inline-flex shrink-0 items-center justify-center', vertical ? 'size-6' : 'relative size-3.5')}>
                      {vertical ? <SessionTabGlyph id={tab.id} selected={isActive} activity={turnActivity} pending={pendingRequest} label={glyphLabel} /> : <SessionProjectIcon
                        directory={resolveGlobalSessionDirectory(tab.session)}
                        projectID={tab.session.projectID || null}
                        className={cn(!vertical && !suppressControls && 'group-hover/session-tab:opacity-0 group-has-[:focus-visible]/session-tab:opacity-0')}
                      />}
                      {!suppressControls ? (
                        <Tooltip>
                        <TooltipTrigger asChild>
                        <button
                          type="button"
                          aria-label={t('header.sessionTabs.closeTab')}
                          onClick={(event) => { event.stopPropagation(); onClose(tab.id); }}
                          onPointerDown={(event) => event.stopPropagation()}
                          className={cn('absolute flex items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:opacity-100 group-hover/session-tab:opacity-100', vertical ? 'end-1 size-5 hover:bg-interactive-hover' : 'inset-0', (!vertical || !isActive) && 'opacity-0')}
                        >
                          <Icon name="close" className="size-3.5" />
                        </button>
                        </TooltipTrigger>
                        <TooltipContent side="bottom" sideOffset={6}><TooltipLabelWithShortcut label={t('header.sessionTabs.closeTab')} shortcut={isActive ? formatShortcutForDisplay(isDesktopShell() ? 'mod+w' : getEffectiveShortcutCombo('close_session_tab', shortcutOverrides), '') : undefined} /></TooltipContent>
                        </Tooltip>
                      ) : null}
                    </span>
                    {leadAvatar ? (
                      <LeadAvatarIcon sessionId={tab.id} avatar={leadAvatar} className="session-tab-lead me-1 size-3 shrink-0" role="img" aria-hidden={false} aria-label={t('sessions.sidebar.session.leadMark')} />
                    ) : null}
                    <div
                      className={cn(
                        'min-w-0 flex-1 overflow-hidden whitespace-nowrap',
                        !suppressControls && 'session-tab-title',
                        isPreview && !suppressControls && 'italic',
                      )}
                    >
                      {isActive ? children : (
                        <div className="flex min-w-0 flex-col justify-center">
                          <span dir="auto" className="block max-w-full oc-ui-start-align text-[0.8125rem] font-medium leading-4">{title}</span>
                        </div>
                      )}
                    </div>
                    <span className="session-tab-state contents">
                    {isAiRenaming ? (
                      <Icon name="loader-4" className="ms-1.5 size-3 shrink-0 animate-spin text-primary" aria-label={t('sessions.aiRename.generating')} />
                    ) : vertical && (pendingRequest || turnActivity === 'running') ? null : pendingRequest ? (
                      <PendingRequestMark kind={pendingRequest} />
                    ) : showDot ? (
                      <SessionActivityIndicator state={turnActivity ?? (isFailed ? 'failed' : 'unread')} className="ms-1.5 shrink-0" />
                    ) : null}
                    </span>
                  </div>
                </div>
              )}
        />
        </TooltipTrigger>
        <TooltipContent side={vertical ? 'top' : 'bottom'} sideOffset={6}><TooltipLabelWithShortcut label={title} shortcut={tabShortcut} /></TooltipContent>
        </Tooltip>
        <ContextMenuContent finalFocus={() => menuReturnsFocus?.() ?? true} className="min-w-[190px]">
          {renderMenu(menuArgs)}
        </ContextMenuContent>
      </ContextMenuRoot>
    </div>
  );
};

type StripProps = {
  host?: HTMLElement | 'mounting' | null;
  title?: string;
  orientation?: 'horizontal' | 'vertical';
  renderMenu: (args: SessionTabMenuArgs) => React.ReactNode;
  onMenuOpenChangeComplete?: (open: boolean) => void;
  suppressActiveTabControls?: boolean;
  menuReturnsFocus?: () => boolean;
  children: React.ReactNode;
};

export function SessionTabsStrip({ host, title, ...props }: StripProps) {
  if (host === 'mounting') return null;
  const strip = <TabList {...props} orientation={host ? 'vertical' : props.orientation} />;
  return host ? <>
    <span dir="auto" className="oc-truncate min-w-0 max-w-full typography-ui-label text-foreground">{title}</span>
    {createPortal(strip, host)}
  </> : strip;
}

const TabList = ({ orientation = 'horizontal', renderMenu, onMenuOpenChangeComplete, suppressActiveTabControls = false, menuReturnsFocus, children }: StripProps) => {
  const { t, direction } = useI18n();
  const vertical = orientation === 'vertical';
  // external: https://docs.dndkit.com/presets/sortable/sortable-strategies RTL uses rectangle sorting because horizontal-list sorting assumes later items are farther right.
  const isRtl = direction === 'rtl';
  const tabIds = useSessionTabsStore((state) => state.tabIds);
  const previewTabId = useSessionTabsStore((state) => state.previewTabId);
  const ensureTab = useSessionTabsStore((state) => state.ensureTab);
  const pinTab = useSessionTabsStore((state) => state.pinTab);
  const closeOtherTabs = useSessionTabsStore((state) => state.closeOtherTabs);
  const reorderTabs = useSessionTabsStore((state) => state.reorderTabs);

  const currentSessionId = useSessionUIStore((state) => state.currentSessionId);
  const setCurrentSession = useSessionUIStore((state) => state.setCurrentSession);
  const activeSessions = useWithoutPendingRemovals(useGlobalSessionsStore((state) => state.activeSessions));

  const perWorkspace = useUIStore((state) => state.sessionTabsPerWorkspace);
  const enterScope = useSessionTabsStore((state) => state.enterScope);
  const sessionsLoaded = useGlobalSessionsStore((state) => state.hasLoaded);
  const currentSessionDirectory = useSessionUIStore((state) => state.currentSessionDirectory);
  const draftOpen = useSessionUIStore((state) => state.newSessionDraft.open);
  const workDraftId = useSessionUIStore((state) => state.newSessionDraft.workDraftId ?? null);
  const draftIsChat = useSessionUIStore((state) => state.newSessionDraft.target === 'chat');
  const draftDirectory = useSessionUIStore((state) => state.newSessionDraft.directoryOverride);
  const draftProjectId = useSessionUIStore((state) => state.newSessionDraft.selectedProjectId ?? null);
  const draftProjectPath = useProjectsStore((state) => {
    const projectId = draftProjectId ?? state.activeProjectId;
    return state.projects.find((project) => project.id === projectId)?.path ?? null;
  });

  const currentRunMemberIds = useMultiRunMemberIds(currentSessionId);
  React.useEffect(() => {
    if (!perWorkspace) {
      enterScope(GLOBAL_SESSION_TAB_SCOPE, () => []);
    } else {
      if (!sessionsLoaded) return;
      const runtimeKey = getRuntimeKey();
      const chatDraft = !currentSessionId && draftOpen && draftIsChat;
      const directory = currentSessionId ? currentSessionDirectory : draftOpen && !draftIsChat ? draftDirectory ?? draftProjectPath : null;
      const scope = chatDraft ? sessionTabChatsScope(runtimeKey) : sessionTabScopeFor(runtimeKey, directory);
      if (!scope) return;
      enterScope(scope, () => sessionTabSeedFor(
        directory,
        useGlobalSessionsStore.getState().activeSessions,
        useProjectsStore.getState().projects.map((project) => project.path),
      ));
    }
    if (currentSessionId) ensureTab(currentSessionId, currentRunMemberIds);
  }, [currentRunMemberIds, currentSessionDirectory, currentSessionId, draftDirectory, draftIsChat, draftOpen, draftProjectPath, ensureTab, enterScope, perWorkspace, sessionsLoaded]);

  const sessionsById = React.useMemo(() => {
    const map = new Map<string, Session>();
    for (const session of activeSessions) map.set(session.id, session);
    return map;
  }, [activeSessions]);

  const tabs = React.useMemo<SessionTab[]>(() => {
    const list: SessionTab[] = [];
    for (const id of tabIds) {
      const session = sessionsById.get(id);
      if (session) list.push({ id, session });
    }
    return list;
  }, [tabIds, sessionsById]);

  const handleSelect = React.useCallback((tab: SessionTab) => {
    setCurrentSession(tab.id, resolveGlobalSessionDirectory(tab.session));
  }, [setCurrentSession]);

  const handleClose = React.useCallback((id: string) => {
    closeSessionTabAndActivateNeighbour(id);
  }, []);

  const showDraftTab = !currentSessionId && draftOpen;
  const draftFirstLine = useSessionDraftsStore((state) => {
    if (!showDraftTab || !workDraftId) return '';
    const text = state.drafts.find((draft) => draft.id === workDraftId)?.text ?? '';
    return text.split(/\r?\n/).find((line) => line.trim())?.trim() ?? '';
  });

  const hasClosableTab = tabs.some((tab) => tab.id === currentSessionId) || (showDraftTab && tabs.length > 0);
  React.useEffect(() => {
    if (!hasClosableTab) return;
    return registerCloseTabTarget(() => {
      const id = useSessionUIStore.getState().currentSessionId;
      if (id) closeSessionTabAndActivateNeighbour(id);
      else activateSessionTabByIndex(-1);
    }, { current: document.body });
  }, [hasClosableTab]);

  const handleCloseOthers = React.useCallback((id: string) => {
    closeOtherTabs(id);
    if (currentSessionId && currentSessionId !== id) {
      const kept = tabs.find((tab) => tab.id === id);
      if (kept) handleSelect(kept);
    }
  }, [closeOtherTabs, currentSessionId, handleSelect, tabs]);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
  );

  const handleDragEnd = React.useCallback((event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      reorderTabs(String(active.id), String(over.id));
    }
  }, [reorderTabs]);

  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  const [edges, setEdges] = React.useState({ left: false, right: false });
  const updateEdges = React.useCallback(() => {
    const node = scrollRef.current;
    if (!node) return;
    const max = node.scrollWidth - node.clientWidth;
    const fromLeft = isRightToLeft(node) ? max + node.scrollLeft : node.scrollLeft;
    const left = fromLeft > 2;
    const right = fromLeft < max - 2;
    setEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
    const bounds = node.getBoundingClientRect();
    let prev: DOMRect | null = null;
    for (const slot of node.querySelectorAll<HTMLElement>('.session-tab-slot')) {
      const rect = slot.getBoundingClientRect();
      const gapStart = prev ? Math.min(prev.right, rect.right) : 0;
      const gapEnd = prev ? Math.max(prev.left, rect.left) : 0;
      slot.toggleAttribute('data-gap-in-view', prev !== null && gapStart >= bounds.left - 1 && gapEnd <= bounds.right + 1);
      prev = rect;
    }
  }, []);
  React.useEffect(() => {
    if (vertical) return;
    updateEdges();
    const node = scrollRef.current;
    if (!node || !globalThis.ResizeObserver) return;
    const observer = new ResizeObserver(updateEdges);
    observer.observe(node);
    return () => observer.disconnect();
  }, [vertical, updateEdges, tabIds, tabs.length, showDraftTab, currentSessionId]);

  React.useEffect(() => {
    const node = scrollRef.current;
    const tab = node?.querySelector<HTMLElement>('[data-active-session-tab]');
    if (!node || !tab) return;
    if (vertical) {
      tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      return;
    }
    const delta = sessionTabRevealDelta(node.getBoundingClientRect(), tab.getBoundingClientRect());
    if (delta === 0) return;
    node.scrollLeft += delta;
    updateEdges();
  }, [currentSessionId, updateEdges, vertical, showDraftTab, tabs.length, suppressActiveTabControls]);

  const maskImage = edges.left && edges.right
    ? `linear-gradient(to right, transparent, black ${SESSION_TAB_EDGE_FADE_PX}px, black calc(100% - ${SESSION_TAB_EDGE_FADE_PX}px), transparent)`
    : edges.left
      ? `linear-gradient(to right, transparent, black ${SESSION_TAB_EDGE_FADE_PX}px)`
      : edges.right
        ? `linear-gradient(to right, black calc(100% - ${SESSION_TAB_EDGE_FADE_PX}px), transparent)`
        : undefined;

  const tabIdsInOrder = React.useMemo(() => tabs.map((tab) => tab.id), [tabs]);
  const tabContentRef = React.useCallback((node: HTMLDivElement | null) => {
    const group = node?.closest<HTMLElement>('[data-tabs-section], [data-rail-tabs]');
    const viewport = node?.parentElement;
    if (!node || !group || !viewport) return;
    const observer = new ResizeObserver(([entry]) => group.style.setProperty('--oc-tab-list-height', `${entry.contentRect.height}px`));
    observer.observe(node);
    let previousHeight = 0;
    const resize = new ResizeObserver(() => {
      const height = viewport.clientHeight;
      const before = previousHeight;
      previousHeight = height;
      if (!height || height >= before || group.dataset.tabsSection !== 'split') return;
      const selected = node.querySelector<HTMLElement>('[data-active-session-tab]');
      if (!selected) return;
      const bottom = selected.getBoundingClientRect().bottom - viewport.getBoundingClientRect().top;
      const pushedOutOfView = bottom > height && bottom <= before + 1;
      if (pushedOutOfView) viewport.scrollTop += bottom - height;
    });
    resize.observe(viewport);
    const retainScroll = () => {
      if (group.hasAttribute('data-tabs-section') || viewport.scrollTop < parseFloat(viewport.style.getPropertyValue('--oc-retained-scroll'))) {
        viewport.style.setProperty('--oc-retained-scroll', `${viewport.scrollTop}px`);
      }
    };
    viewport.addEventListener('scroll', retainScroll, { passive: true });
    return () => {
      observer.disconnect();
      resize.disconnect();
      viewport.removeEventListener('scroll', retainScroll);
    };
  }, []);

  const showPendingTab = Boolean(currentSessionId) && !tabs.some((tab) => tab.id === currentSessionId);

  return (
    <div className={vertical ? 'flex min-h-0 w-full flex-col gap-1 px-1' : 'flex h-full min-w-0 flex-1 items-center'} role="tablist" aria-orientation={orientation} aria-label={t('header.sessionTabs.stripAria')}>
      <div
        ref={scrollRef}
        onScroll={vertical ? undefined : updateEdges}
        onWheel={vertical ? undefined : scrollTabsWithWheel}
        className={vertical ? 'session-tabs-vertical min-h-0 w-full overflow-x-hidden overflow-y-auto overscroll-y-contain' : 'session-tabs-scroll flex min-w-0 flex-initial items-center gap-1.5 overflow-x-auto overscroll-x-contain'}
        style={!vertical && maskImage ? { maskImage, WebkitMaskImage: maskImage } : undefined}
        data-tabs-overflow={!vertical && (edges.left || edges.right) ? '' : undefined}
      >
        <div ref={vertical ? tabContentRef : undefined} role="presentation" className={vertical ? 'flex flex-col gap-1 overflow-clip' : 'flex h-full w-max flex-none items-center gap-1.5 overflow-clip'}>
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            modifiers={[vertical ? restrictToYAxis : restrictToXAxis]}
            onDragEnd={handleDragEnd}
          >
            <SortableContext items={tabIdsInOrder} strategy={vertical ? verticalListSortingStrategy : isRtl ? rectSortingStrategy : horizontalListSortingStrategy}>
              {tabs.map((tab, index) => (
                <SessionTabItem
                  tabNumber={index + 1}
                  vertical={vertical}
                  key={tab.id}
                  tab={tab}
                  isActive={tab.id === currentSessionId}
                  isPreview={tab.id === previewTabId}
                  suppressControls={tab.id === currentSessionId && suppressActiveTabControls}
                  onSelect={handleSelect}
                  onPin={pinTab}
                  onClose={handleClose}
                  renderMenu={renderMenu}
                  closeOtherTabs={handleCloseOthers}
                  onMenuOpenChangeComplete={onMenuOpenChangeComplete}
                  menuReturnsFocus={menuReturnsFocus}
                >
                  {tab.id === currentSessionId ? children : null}
                </SessionTabItem>
              ))}
            </SortableContext>
          </DndContext>
          {showDraftTab ? (
            <div
              role="tab"
              aria-selected
              aria-label={vertical ? draftFirstLine || t('sessions.switcher.draftTitle') : undefined}
              className={cn('app-region-no-drag session-tab-slot flex shrink-0 items-center rounded-md bg-interactive-selection px-2 text-interactive-selection-foreground', vertical ? 'h-8 w-full' : 'h-7 w-44')}
              data-active="true"
              data-active-session-tab
            >
              <Icon name="edit" className={cn('me-1.5 shrink-0', vertical ? 'size-4' : 'size-3.5')} />
              <div className="session-tab-title min-w-0 flex-1 overflow-hidden whitespace-nowrap italic">
                <span dir="auto" className="block max-w-full oc-ui-start-align text-[0.8125rem] font-medium leading-4">
                  {draftFirstLine || t('sessions.switcher.draftTitle')}
                </span>
              </div>
            </div>
          ) : null}
          {showPendingTab ? (
            <div
              role="tab"
              aria-selected
              className={cn('app-region-no-drag session-tab-slot flex shrink-0 items-center rounded-md bg-interactive-selection px-2', vertical ? 'h-8 w-full' : 'h-7 w-44')}
              data-active="true"
            >
              <div className="min-w-0 flex-1 overflow-hidden whitespace-nowrap">{children}</div>
            </div>
          ) : null}
        </div>
      </div>
      {!vertical && <NewSessionTabButton />}
    </div>
  );
};

export function NewSessionTabButton({ rail = false }: { rail?: boolean }) {
  const { t } = useI18n();
  const shortcutOverrides = useUIStore((state) => state.shortcutOverrides);
  const label = t('sessions.sidebar.header.actions.newSession');
  const openNewSessionHere = () => {
    const { currentSessionId, newSessionDraft, openNewSessionDraft } = useSessionUIStore.getState();
    const directory = currentSessionId ? useDirectoryStore.getState().currentDirectory : newSessionDraft.directoryOverride;
    openNewSessionDraft(directory ? { directoryOverride: directory } : undefined);
  };
  return <Tooltip>
    <TooltipTrigger asChild>
      <button type="button" onClick={openNewSessionHere} aria-label={label} data-session-add=""
        className={cn('app-region-no-drag inline-flex shrink-0 items-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', rail ? 'h-8 w-full' : 'ms-1 size-6 justify-center')}>
        <Icon name="add" className={rail ? 'mx-2 size-4 shrink-0' : 'size-4'} />
        {rail && <span data-add-label="" className="typography-ui-label truncate">{label}</span>}
      </button>
    </TooltipTrigger>
    <TooltipContent side="bottom" sideOffset={6}><TooltipLabelWithShortcut label={label} shortcut={formatShortcutForDisplay(getEffectiveShortcutCombo('new_chat', shortcutOverrides), '')} /></TooltipContent>
  </Tooltip>;
}

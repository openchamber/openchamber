import React from 'react';
import { useShallow } from 'zustand/react/shallow';

import { TerminalView } from '@/components/views/TerminalView';
import { BrowserPane } from '@/components/browser/BrowserPane';
import { ChatView } from '@/components/views/ChatView';
import { BeforeChatLeaves } from './BeforeChatLeaves';
import { SideChatSessionLine } from './SideChatSessionLine';
import { Icon } from '@/components/icon/Icon';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { useReportBrowserPagesZone } from '@/hooks/useReportBrowserPagesZone';
import { useGuestTabsInScope } from '@/hooks/useGuestSurfaces';
import { isSameUpstream } from '@/lib/locations/location';
import { useDraftRemoteTarget } from '@/lib/locations/useDraftRemoteTarget';
import { panelContentDirectory } from '@/lib/spaces/space-creation-requests';
import { SpacePreparing } from '@/components/session/spaces/SpacePreparing';
import { FolderGonePane } from '@/components/session/FolderGonePane';
import { useWatchedFolderGone } from '@/lib/locations/folderPresence';
import { resolvePlanRequestOwner, useProjectContextOwner } from '@/hooks/useProjectContextOwner';
import { useViewedNodePlan } from '@/lib/viewedNodePlan';
import { browserPanelKey, useFieldDictationStore, useFieldPanelOpen } from '@/lib/dictation/fieldDictation';
import { knowledgePanelKey } from '@/hooks/useKnowledgeDraft';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useSync } from '@/sync/use-sync';
import { useI18n } from '@/lib/i18n';
import { resolveProjectContextId } from '@/lib/projectContextApi';
import { cn } from '@/lib/utils';
import { canDriveBrowserPage } from '@/lib/browser/hostCapability';
import { registerBrowserCloser, registerBrowserOpener, registerBrowserTabActivity, registerSleepingBrowserTab, setShownBrowserTab } from '@/lib/browser/controlClient';
import { AGENT_TAB_IDLE_MS, dropIdleAgentTabs, pickLiveBrowserTabs, touchRecentBrowserTab } from '@/lib/browser/liveTabs';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { useGuestsStore } from '@/lib/guests/store';
import { guestHasSharedSurface, guestSurfaceDocking, type GuestSurfaceDocking } from '@/lib/guests/surfaces';
import { isPluginContextPanelMode, pluginIdFromMode } from '@/lib/surfaces/modes';
import {
  getZoneView,
  resolveZoneActiveTab,
  zoneOfMode,
  type ContextZone,
} from '@/lib/workspace/zones';
import { useFilesViewTabsStore } from '@/stores/useFilesViewTabsStore';
import { normalizeContextPanelDirectoryKey, useUIStore, type PendingDiffScope } from '@/stores/useUIStore';
import { markSessionViewed } from '@/sync/notification-store';
import { useSessionUnreadReply } from '@/sync/session-unread';
import { setExternallyViewedSession } from '@/sync/sync-context';
import { ContextPanelHeaderSlotProvider } from './contextPanelHeaderSlot';
import { getSessionIDFromDedupeKey } from './contextPanelSessionTitles';
import { SharedPageBody } from '@/components/chat/sharePages/inbox/SharedPageBody';
import { parseSharedPageTarget } from '@/components/chat/sharePages/pageRoute';
import { EditorTreeColumn } from './EditorTreeColumn';
import { SidebarFilesTree } from './SidebarFilesTree';
import { startZoneDragGesture } from './zoneDrag';
import { ZoneSurfaceDragContext } from './zoneSurfaceDragContext';
import { useZoneHostsStore } from './zoneHosts';
import { useRightSlotStore } from './rightSlot';
import { useOpenUntilSettled, useOpenWhenSettled } from '@/hooks/useOpenUntilSettled';
import { useMountedSideChat } from '@/hooks/useMountedSideChat';
import { useTrueFor } from '@/hooks/useTrueFor';
import { useClosingZoneTab } from './useClosingZoneTab';
import { FileEditorSlotPane } from './FileEditorSlotPane';
import { useKeptFileEditors } from './useKeptFileEditors';
import { isZoneDisplaced } from './zoneFitWatch';
import { ZonePane } from './ZonePane';
import { isZoneExposed } from './zoneInteractiveContext';
import { guestPaneVisibility } from './guestPaneVisibility';
import { useVisibleSidebarExtension } from './useVisibleSidebarExtension';
import { PauseClock } from '@/components/ui/pause-clock';

import { DiffView, FilesView, GitView, GuestPanelContent, WalkthroughView } from './contextSurfaceLoaders';

const MemoTerminalView = React.memo(TerminalView);

type PanelBrowserTab = {
  directory: string;
  id: string;
  targetPath: string | null;
  ownerSessionId: string | null;
  usesUserLogins: boolean;
};

const browserTabRenderKey = (directory: string, tabId: string): string => `${directory}\u0000${tabId}`;
const AGENT_TAB_IDLE_SWEEP_MS = 60_000;
const CLOSED_CHAT_RELEASE_MS = 30_000;

export const ContextSurfacePanes: React.FC = () => {
  const { t } = useI18n();
  const effectiveDirectory = useEffectiveDirectory() ?? '';
  const directoryKey = React.useMemo(
    () => (effectiveDirectory ? normalizeContextPanelDirectoryKey(effectiveDirectory) : ''),
    [effectiveDirectory],
  );
  const panelState = useGuestTabsInScope(useUIStore((state) => (directoryKey ? state.contextPanelByDirectory[directoryKey] : undefined)));
  const sidebar = useVisibleSidebarExtension(directoryKey);
  const sidebarVisible = useZoneHostsStore((state) => state.sidebarVisible);
  const draftSpace = useDraftRemoteTarget();
  const spacePreparing = draftSpace?.kind === 'preparing';
  const folderGone = useWatchedFolderGone(draftSpace ? null : effectiveDirectory || null);
  const folderGonePane = folderGone ? <FolderGonePane directory={effectiveDirectory} /> : null;
  const draftSpaceDirectory = draftSpace?.kind === 'ready' ? draftSpace.directory : null;
  const contentDirectory = panelContentDirectory(draftSpace, effectiveDirectory) ?? '';
  const placement = useUIStore((state) => state.contextSurfaceZones);
  const contextPanelByDirectory = useUIStore((state) => state.contextPanelByDirectory);
  const closeContextPanelTab = useUIStore((state) => state.closeContextPanelTab);
  const closeContextFile = useUIStore((state) => state.closeContextFile);
  const openContextPanelTab = useUIStore((state) => state.openContextPanelTab);
  const openAgentBrowserTab = useUIStore((state) => state.openAgentBrowserTab);
  const openContextFile = useUIStore((state) => state.openContextFile);
  const contextEditorTreeVisible = useUIStore((state) => state.contextEditorTreeVisible);
  const contextEditorVisible = useUIStore((state) => state.contextEditorVisible);
  const fileTreeSide = useUIStore((state) => state.fileTreeSide);
  const setSelectedFilePath = useFilesViewTabsStore((state) => state.setSelectedPath);
  const headerSlots = useZoneHostsStore((state) => state.headerSlot);

  const tabs = React.useMemo(() => panelState?.tabs ?? [], [panelState?.tabs]);

  const chatCovered = useRightSlotStore((state) => state.chatCovered);

  const storedZones = React.useMemo(() => {
    const viewOf = (zone: ContextZone) => {
      const activeTab = panelState ? resolveZoneActiveTab(panelState, placement, zone) : null;
      const covered = zone === 'bottom' && chatCovered;
      return { activeTab, isOpen: Boolean(panelState && getZoneView(panelState, zone).isOpen && activeTab) && !covered };
    };
    return { left: viewOf('left'), right: viewOf('right'), bottom: viewOf('bottom') };
  }, [chatCovered, panelState, placement]);
  const zones = {
    left: { ...storedZones.left, activeTab: useClosingZoneTab(storedZones.left.activeTab, storedZones.left.isOpen) },
    right: { ...storedZones.right, activeTab: useClosingZoneTab(storedZones.right.activeTab, storedZones.right.isOpen) },
    bottom: { ...storedZones.bottom, activeTab: useClosingZoneTab(storedZones.bottom.activeTab, storedZones.bottom.isOpen) },
  };

  const settledShown = {
    left: useOpenUntilSettled(zones.left.isOpen),
    right: useOpenUntilSettled(zones.right.isOpen),
    bottom: useOpenUntilSettled(zones.bottom.isOpen),
  };
  const contentHidden = (zone: ContextZone): boolean => !settledShown[zone];
  const settledOpen = {
    left: useOpenWhenSettled(zones.left.isOpen),
    right: useOpenWhenSettled(zones.right.isOpen),
    bottom: useOpenWhenSettled(zones.bottom.isOpen),
  };
  const surfaceMountedRef = React.useRef<{ dir: string; modes: Set<string> }>({ dir: directoryKey, modes: new Set() });
  if (surfaceMountedRef.current.dir !== directoryKey) {
    surfaceMountedRef.current = { dir: directoryKey, modes: new Set() };
  }
  for (const z of ['left', 'right', 'bottom'] as const) {
    const mode = zones[z].activeTab?.mode;
    if (zones[z].isOpen && mode) surfaceMountedRef.current.modes.add(mode);
  }
  const paneReady = (mode: string): boolean => surfaceMountedRef.current.modes.has(mode);
  const interactive = {
    left: isZoneExposed(zones.left.isOpen, settledOpen.left, zones.left.activeTab?.mode),
    right: isZoneExposed(zones.right.isOpen, settledOpen.right, zones.right.activeTab?.mode),
    bottom: isZoneExposed(zones.bottom.isOpen, settledOpen.bottom, zones.bottom.activeTab?.mode),
  };

  const zoneFor = (mode: Parameters<typeof zoneOfMode>[1]) => {
    const zone = zoneOfMode(placement, mode);
    return { zone, ...zones[zone] };
  };
  const fileZone = zoneFor('file');
  const chatZone = zoneFor('chat');
  const browserZone = zoneFor('browser');
  const gitZone = zoneFor('git');
  const diffZone = zoneFor('diff');
  const terminalZone = zoneFor('terminal');
  const walkthroughZone = zoneFor('walkthrough');

  const [recentBrowserTabs, setRecentBrowserTabs] = React.useState<readonly string[]>([]);
  const browserTabLastUsed = React.useRef(new Map<string, number>());
  const wakeBrowserTab = React.useCallback((directory: string, tabId: string) => {
    const key = browserTabRenderKey(directory, tabId);
    browserTabLastUsed.current.set(key, Date.now());
    setRecentBrowserTabs((current) => touchRecentBrowserTab(current, key));
  }, []);
  React.useEffect(() => registerBrowserTabActivity((directory, tabId) => {
    browserTabLastUsed.current.set(browserTabRenderKey(directory, tabId), Date.now());
  }), []);
  const liveBrowserTabLimit = useUIStore((state) => state.liveBrowserTabLimit);
  const agentBrowserSharesLogins = useUIStore((state) => state.agentBrowserSharesLogins);

  React.useEffect(() => registerBrowserOpener((url, context, options) => {
    const directory = context.directory ? normalizeContextPanelDirectoryKey(context.directory) : directoryKey;
    if (!directory) return null;
    const tabId = openAgentBrowserTab(directory, url, context.sessionId, options);
    if (tabId) wakeBrowserTab(directory, tabId);
    return tabId;
  }), [directoryKey, openAgentBrowserTab, wakeBrowserTab]);
  React.useEffect(() => registerBrowserCloser((directory, tabId) => {
    const tabs = useUIStore.getState().contextPanelByDirectory[directory]?.tabs;
    if (!tabs?.some((tab) => tab.id === tabId && tab.mode === 'browser')) return false;
    closeContextPanelTab(directory, tabId);
    return true;
  }), [closeContextPanelTab]);
  React.useEffect(() => subscribeOpenchamberEvents((event) => {
    if (event.type !== 'file-open-request') return;
    const directory = event.directory ?? effectiveDirectory;
    if (!directory) return;
    openContextFile(directory, event.path);
  }), [effectiveDirectory, openContextFile]);
  React.useEffect(() => subscribeOpenchamberEvents((event) => {
    if (event.type !== 'plan-open-request') return;
    if (event.nodePlan && event.sessionId && event.directory) {
      useViewedNodePlan.setState({ plan: { ...event.nodePlan, directory: event.directory, sessionId: event.sessionId, title: event.title } });
      useUIStore.getState().openContextPanelTab(event.directory, { mode: 'notes' });
      return;
    }
    const directory = event.directory ?? effectiveDirectory;
    const projectRef = resolvePlanRequestOwner(directory, event.projectId);
    if (!directory || !projectRef) return;
    useUIStore.getState().openProjectKnowledgePlan(directory, resolveProjectContextId(projectRef), event.planId);
  }), [effectiveDirectory]);

  const storedBrowserTab = storedZones[browserZone.zone].activeTab;
  const shownBrowserTabId = storedBrowserTab?.mode === 'browser' ? storedBrowserTab.id : null;
  React.useEffect(() => {
    setShownBrowserTab(directoryKey, shownBrowserTabId);
  }, [directoryKey, shownBrowserTabId]);

  const fileActiveTab = storedZones[fileZone.zone].activeTab;
  React.useEffect(() => {
    if (!contentDirectory || fileActiveTab?.mode !== 'file' || !fileActiveTab.targetPath) {
      return;
    }
    const sameUpstream = isSameUpstream(fileActiveTab.targetPath, contentDirectory);
    setSelectedFilePath(normalizeContextPanelDirectoryKey(contentDirectory), fileActiveTab.targetPath, { allowOutsideRoot: !draftSpace && sameUpstream });
  }, [contentDirectory, draftSpace, fileActiveTab, setSelectedFilePath]);

  const hasOpenEditorFile = React.useMemo(
    () => tabs.some((tab) => tab.mode === 'file' && tab.targetPath),
    [tabs],
  );
  const hasFileTabs = React.useMemo(() => tabs.some((tab) => tab.mode === 'file'), [tabs]);
  const showsEditor = hasOpenEditorFile && (contextEditorVisible || !contextEditorTreeVisible);
  const isFileTabActive = fileZone.activeTab?.mode === 'file';
  const fileEditors = useKeptFileEditors(directoryKey, effectiveDirectory, contentDirectory);
  const showsFileEditor = hasOpenEditorFile && !spacePreparing && !folderGonePane;
  const mountedFileEditors = [
    ...(showsFileEditor && (paneReady('file') || fileEditors.shownSlot.holdsLiveEditor) ? [fileEditors.shownSlot] : []),
    ...fileEditors.keptSlots.filter((slot) => (
      contextPanelByDirectory[slot.directoryKey]?.tabs.some((tab) => tab.mode === 'file' && tab.targetPath)
    )),
    // A frame that changes its place in the document reloads, so the order never follows the selection.
  ].sort((a, b) => a.id - b.id);

  const handleCloseEditorFile = React.useCallback((filePath: string) => {
    if (directoryKey) closeContextFile(directoryKey, filePath);
  }, [closeContextFile, directoryKey]);

  const chatActiveTab = chatZone.isOpen && chatZone.activeTab?.mode === 'chat' ? chatZone.activeTab : null;
  const activeChatSessionID = chatActiveTab ? getSessionIDFromDedupeKey(chatActiveTab.dedupeKey) : null;
  const activeChatDirectory = React.useMemo(() => {
    const own = chatActiveTab?.targetDirectory ? normalizeContextPanelDirectoryKey(chatActiveTab.targetDirectory) : '';
    return own || directoryKey || null;
  }, [chatActiveTab?.targetDirectory, directoryKey]);
  const lastChatTab = chatZone.activeTab?.mode === 'chat' ? chatZone.activeTab : null;
  const lastChatSessionID = lastChatTab ? getSessionIDFromDedupeKey(lastChatTab.dedupeKey) : null;
  const unreadReply = useSessionUnreadReply(lastChatSessionID ?? '');
  const missedReply = unreadReply !== null && contentHidden(chatZone.zone);
  const chatReleased = useTrueFor(!chatZone.isOpen, missedReply ? 0 : CLOSED_CHAT_RELEASE_MS);
  const heldByMainChat = useSessionUIStore((state) => (
    !chatZone.isOpen && lastChatSessionID !== null && state.currentSessionId === lastChatSessionID
  ));
  const { prefetchSession } = useSync();
  const chatMounted = useMountedSideChat({
    sessionId: lastChatSessionID,
    directory: (lastChatTab?.targetDirectory ? normalizeContextPanelDirectoryKey(lastChatTab.targetDirectory) : '') || directoryKey || null,
    unreadReply,
    isOpen: chatZone.isOpen,
    released: chatReleased,
    shownElsewhere: heldByMainChat,
    load: prefetchSession,
  });
  const mountedChatTab = chatMounted ? lastChatTab : null;
  const mountedChatSessionID = mountedChatTab ? lastChatSessionID : null;
  const mountedChatDirectory = React.useMemo(() => (
    mountedChatTab?.targetDirectory ? normalizeContextPanelDirectoryKey(mountedChatTab.targetDirectory) : ''
  ) || directoryKey || null, [directoryKey, mountedChatTab?.targetDirectory]);
  const mountedChatPinnedSession = React.useMemo(
    () => (mountedChatSessionID ? { sessionId: mountedChatSessionID, directory: mountedChatDirectory } : null),
    [mountedChatSessionID, mountedChatDirectory],
  );

  const saveSideChatPlaceRef = React.useRef<(() => void) | null>(null);
  const saveSideChatPlace = React.useCallback(() => saveSideChatPlaceRef.current?.(), []);

  React.useEffect(() => {
    if (!activeChatDirectory || !activeChatSessionID || typeof window === 'undefined') {
      return;
    }

    const markActiveChatViewed = () => {
      if (document.visibilityState === 'hidden' || !document.hasFocus()) {
        setExternallyViewedSession(activeChatDirectory, activeChatSessionID, false);
        return;
      }

      markSessionViewed(activeChatSessionID);
      setExternallyViewedSession(activeChatDirectory, activeChatSessionID, true);
    };

    markActiveChatViewed();
    const interval = window.setInterval(markActiveChatViewed, 10_000);
    window.addEventListener('focus', markActiveChatViewed);
    window.addEventListener('blur', markActiveChatViewed);
    document.addEventListener('visibilitychange', markActiveChatViewed);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', markActiveChatViewed);
      window.removeEventListener('blur', markActiveChatViewed);
      document.removeEventListener('visibilitychange', markActiveChatViewed);
      setExternallyViewedSession(activeChatDirectory, activeChatSessionID, false);
    };
  }, [activeChatDirectory, activeChatSessionID]);

  const gitTabIsGit = gitZone.activeTab?.mode === 'git';
  const gitTabTargetPath = gitZone.activeTab?.targetPath;
  const gitTabDiffScope = gitZone.activeTab?.diffScope;
  const handleGitScopeChange = React.useCallback((nextScope: PendingDiffScope) => {
    if (!directoryKey || !gitTabIsGit || gitTabDiffScope === nextScope) {
      return;
    }

    openContextPanelTab(directoryKey, {
      mode: 'git',
      targetPath: gitTabTargetPath,
      stagedDiff: nextScope === 'staged',
      diffScope: nextScope,
    });
  }, [directoryKey, gitTabDiffScope, gitTabIsGit, gitTabTargetPath, openContextPanelTab]);

  const diffActiveTab = diffZone.activeTab;
  const handleDiffScopeChange = React.useCallback((nextScope: PendingDiffScope) => {
    if (!directoryKey || diffActiveTab?.mode !== 'diff') {
      return;
    }

    openContextPanelTab(directoryKey, {
      mode: 'diff',
      targetPath: diffActiveTab.targetPath,
      targetDirectory: diffActiveTab.targetDirectory,
      stagedDiff: nextScope === 'staged',
      diffScope: nextScope,
    });
  }, [diffActiveTab, directoryKey, openContextPanelTab]);

  const recordingPanels = useFieldDictationStore(useShallow((state) => state.recordings.map((recording) => recording.panelKey)));
  const notesZone = zoneFor('notes');
  const knowledgeProject = useProjectContextOwner(useSessionUIStore((state) => state.currentSessionDirectory));
  useFieldPanelOpen(
    knowledgeProject ? knowledgePanelKey(knowledgeProject.path) : null,
    notesZone.isOpen && tabs.some((tab) => tab.mode === 'notes'),
  );

  const visibleBrowserTabId = browserZone.isOpen && browserZone.activeTab?.mode === 'browser' ? browserZone.activeTab.id : null;
  React.useEffect(() => {
    if (visibleBrowserTabId && directoryKey) wakeBrowserTab(directoryKey, visibleBrowserTabId);
  }, [directoryKey, visibleBrowserTabId, wakeBrowserTab]);
  const shownBrowserTabKey = React.useRef<string | null>(null);
  React.useEffect(() => {
    shownBrowserTabKey.current = visibleBrowserTabId && directoryKey ? browserTabRenderKey(directoryKey, visibleBrowserTabId) : null;
  }, [directoryKey, visibleBrowserTabId]);
  React.useEffect(() => {
    const sweep = () => {
      const now = Date.now();
      const lastUsed = browserTabLastUsed.current;
      if (shownBrowserTabKey.current) lastUsed.set(shownBrowserTabKey.current, now);
      const agentTabs = new Set<string>();
      for (const [directory, directoryState] of Object.entries(useUIStore.getState().contextPanelByDirectory)) {
        for (const tab of directoryState.tabs) {
          if (tab.mode === 'browser' && tab.ownerSessionId !== null) agentTabs.add(browserTabRenderKey(directory, tab.id));
        }
      }
      setRecentBrowserTabs((current) => dropIdleAgentTabs(current, agentTabs, lastUsed, now - AGENT_TAB_IDLE_MS));
    };
    const interval = window.setInterval(sweep, AGENT_TAB_IDLE_SWEEP_MS);
    return () => window.clearInterval(interval);
  }, []);
  const { loadedBrowserTabs, sleepingBrowserTabs } = React.useMemo(() => {
    const recent = new Set(recentBrowserTabs);
    const openUserTabs = new Set<string>();
    for (const [directory, directoryState] of Object.entries(contextPanelByDirectory)) {
      for (const tab of directoryState.tabs) {
        if (tab.mode === 'browser' && tab.ownerSessionId === null) openUserTabs.add(browserTabRenderKey(directory, tab.id));
      }
    }
    const liveUserTabs = pickLiveBrowserTabs(recentBrowserTabs, openUserTabs, liveBrowserTabLimit);
    const loaded: PanelBrowserTab[] = [];
    const sleeping: PanelBrowserTab[] = [];
    for (const [directory, directoryState] of Object.entries(contextPanelByDirectory)) {
      const isShownDirectory = directory === directoryKey;
      for (const tab of directoryState.tabs) {
        if (tab.mode !== 'browser') continue;
        const key = browserTabRenderKey(directory, tab.id);
        const isUserTab = tab.ownerSessionId === null;
        const isLoaded = (isShownDirectory && tab.id === visibleBrowserTabId)
          || (isUserTab ? liveUserTabs.has(key) : recent.has(key))
          || recordingPanels.includes(browserPanelKey(directory, tab.id));
        if (!isLoaded && !isShownDirectory && isUserTab) continue;
        const entry = { directory, id: tab.id, targetPath: tab.targetPath, ownerSessionId: tab.ownerSessionId, usesUserLogins: tab.usesUserLogins === true };
        (isLoaded ? loaded : sleeping).push(entry);
      }
    }
    loaded.sort((a, b) => (browserTabRenderKey(a.directory, a.id) < browserTabRenderKey(b.directory, b.id) ? -1 : 1));
    return { loadedBrowserTabs: loaded, sleepingBrowserTabs: sleeping };
  }, [contextPanelByDirectory, directoryKey, liveBrowserTabLimit, recentBrowserTabs, recordingPanels, visibleBrowserTabId]);
  useReportBrowserPagesZone(canDriveBrowserPage() && loadedBrowserTabs.length > 0 ? browserZone.zone : null);
  React.useEffect(() => {
    if (!window.__OPENCHAMBER_ELECTRON__) return;
    const unregister = sleepingBrowserTabs.map((tab) => registerSleepingBrowserTab({
      tabId: tab.id,
      directory: tab.directory,
      ownerSessionId: tab.ownerSessionId,
      describe: () => ({ title: '', url: tab.targetPath ?? '' }),
      wake: () => wakeBrowserTab(tab.directory, tab.id),
    }));
    return () => unregister.forEach((release) => release());
  }, [sleepingBrowserTabs, wakeBrowserTab]);

  const gitTab = React.useMemo(() => tabs.find((tab) => tab.mode === 'git') ?? null, [tabs]);
  const diffTabs = React.useMemo(() => tabs.filter((tab) => tab.mode === 'diff'), [tabs]);
  const terminalTab = React.useMemo(
    () => tabs.find((tab) => tab.mode === 'terminal') ?? null,
    [tabs],
  );
  const walkthroughTab = React.useMemo(() => tabs.find((tab) => tab.mode === 'walkthrough') ?? null, [tabs]);
  const pluginTabs = React.useMemo(() => {
    const nativeTabs = tabs.filter((tab) => isPluginContextPanelMode(tab.mode) && tab.id !== sidebar?.tab.id);
    return sidebar ? [...nativeTabs, sidebar.tab] : nativeTabs;
  }, [sidebar, tabs]);
  const pageTabs = React.useMemo(() => tabs.filter((tab) => tab.mode === 'pages' && tab.targetPath), [tabs]);
  const guests = useGuestsStore((state) => state.guests);
  const surfaceGuestIds = React.useMemo(
    () => new Set(guests.filter(guestHasSharedSurface).map((guest) => guest.id)),
    [guests],
  );
  const surfaceDockings = React.useMemo(() => {
    const dockings = new Map<string, GuestSurfaceDocking>();
    for (const guest of guests) {
      const docking = guestSurfaceDocking(guest);
      if (docking) dockings.set(guest.id, docking);
    }
    return dockings;
  }, [guests]);

  const terminalTabId = terminalTab?.id ?? null;
  const handleLastTerminalTabClosed = React.useCallback(() => {
    if (directoryKey && terminalTabId) closeContextPanelTab(directoryKey, terminalTabId);
  }, [closeContextPanelTab, directoryKey, terminalTabId]);

  const terminalZoneOfPlacement = terminalZone.zone;
  const terminalDragOut = React.useCallback((isOutside: (point: { x: number; y: number }) => boolean) => {
    const gesture = startZoneDragGesture({ mode: 'terminal', label: t('layout.mainTab.terminal'), from: terminalZoneOfPlacement }, isOutside);
    return { finish: () => gesture.finish(directoryKey), cancel: gesture.cancel };
  }, [directoryKey, t, terminalZoneOfPlacement]);

  const headerSlotFor = (zone: ContextZone, active: boolean): HTMLElement | null => (active ? headerSlots[zone] : null);


  const [seenPluginTabs, setSeenPluginTabs] = React.useState<ReadonlySet<string>>(() => new Set());
  const newlyShownPluginTabs = [...pluginTabs, ...pageTabs].filter((tab) => {
    if (seenPluginTabs.has(tab.id)) return false;
    if (tab.id === sidebar?.tab.id) return true;
    const zone = zoneFor(tab.mode);
    return zone.isOpen && zone.activeTab?.id === tab.id;
  });
  if (newlyShownPluginTabs.length > 0) {
    setSeenPluginTabs(new Set([...seenPluginTabs, ...newlyShownPluginTabs.map((tab) => tab.id)]));
  }

  return (
    <>
      {hasFileTabs || mountedFileEditors.length > 0 ? (
        <ZonePane
          zone={fileZone.zone}
          interactive={interactive[fileZone.zone]}
          isOpen={fileZone.isOpen}
          hidden={contentHidden(fileZone.zone)}
          className={cn('absolute inset-0 flex', fileTreeSide === 'left' && 'flex-row-reverse', isFileTabActive ? 'flex' : 'hidden')}
        >
          {spacePreparing || folderGonePane ? (
            <div className="h-full min-w-0 flex-1">{folderGonePane ?? <SpacePreparing />}</div>
          ) : !hasOpenEditorFile && !contextEditorTreeVisible ? (
            <div className="flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <Icon name="file-code" className="h-12 w-12 text-muted-foreground/50" />
              <div className="typography-ui-header text-foreground">{t('contextPanel.editorEmpty.title')}</div>
              <div className="max-w-sm typography-micro text-muted-foreground">{t('contextPanel.editorEmpty.description')}</div>
            </div>
          ) : null}
          <div className={cn('relative h-full min-w-0 flex-1', !(showsFileEditor && showsEditor) && 'hidden')}>
            {mountedFileEditors.map((slot) => {
              const shown = slot === fileEditors.shownSlot;
              return (
                <FileEditorSlotPane key={slot.id} shown={shown} interactive={interactive[fileZone.zone]}>
                  <FilesView
                    visible={!contentHidden(fileZone.zone) && isFileTabActive && showsEditor}
                    place={slot.place}
                    parked={!shown}
                    slotId={slot.id}
                    onLiveEditorChange={fileEditors.onLiveEditorChange}
                    onCloseFile={handleCloseEditorFile}
                  />
                </FileEditorSlotPane>
              );
            })}
          </div>
          {!hasFileTabs || spacePreparing || folderGonePane ? null : (
            <EditorTreeColumn visible={contextEditorTreeVisible} fill={!showsEditor} stretch={fileZone.zone === 'bottom'} side={fileTreeSide}>
              {paneReady('file') ? <SidebarFilesTree visible={contextEditorTreeVisible && fileZone.isOpen && isFileTabActive} /> : null}
            </EditorTreeColumn>
          )}
        </ZonePane>
      ) : null}
      <BeforeChatLeaves chatId={mountedChatTab?.id ?? null} onBeforeLeave={saveSideChatPlace}>
      {mountedChatTab && mountedChatSessionID && mountedChatPinnedSession ? (
        <ZonePane key={mountedChatTab.id} zone={chatZone.zone} interactive={interactive[chatZone.zone]} isOpen={chatZone.isOpen} hidden={contentHidden(chatZone.zone)} className="absolute inset-0 bg-background">
          <section
            aria-label={t('contextPanel.iframe.sessionChatTitle', { sessionID: mountedChatSessionID })}
            className="flex h-full flex-col"
          >
            <SideChatSessionLine sessionId={mountedChatSessionID} directory={mountedChatDirectory} />
            <div className="min-h-0 flex-1">
              <ChatView
                active={chatZone.isOpen}
                pinnedSession={mountedChatPinnedSession}
                readOnly={mountedChatTab.readOnly}
                savePlaceRef={saveSideChatPlaceRef}
              />
            </div>
          </section>
        </ZonePane>
      ) : null}
      </BeforeChatLeaves>
      {loadedBrowserTabs.map((tab) => {
        const shown = tab.directory === directoryKey && browserZone.activeTab?.id === tab.id;
        const siteDirectory = tab.directory === directoryKey ? draftSpaceDirectory ?? tab.directory : tab.directory;
        return (
          <ZonePane
            key={browserTabRenderKey(tab.directory, tab.id)}
            zone={browserZone.zone}
            interactive={interactive[browserZone.zone]}
            isOpen={browserZone.isOpen}
            hidden={contentHidden(browserZone.zone)}
            className={cn('absolute inset-0', !shown && 'invisible pointer-events-none')}
          >
            <div className="h-full" aria-hidden={!shown || undefined}>
              <PauseClock paused={!shown}>
              {tab.directory === directoryKey && folderGonePane ? folderGonePane : tab.directory === directoryKey && spacePreparing ? <SpacePreparing /> : (
                <BrowserPane
                  key={tab.ownerSessionId !== null && !tab.usesUserLogins && !agentBrowserSharesLogins ? `${siteDirectory}\u0000agent` : siteDirectory}
                  initialUrl={tab.targetPath ?? ''}
                  directory={tab.directory}
                  siteDirectory={siteDirectory}
                  tabID={tab.id}
                  ownerSessionId={tab.ownerSessionId}
                  usesUserLogins={tab.usesUserLogins}
                  visible={shown && browserZone.isOpen}
                  panelOpen={tab.directory === directoryKey && browserZone.isOpen}
                />
              )}
              </PauseClock>
            </div>
          </ZonePane>
        );
      })}
      {gitTab ? (
        <ZonePane
          key={gitTab.id}
          zone={gitZone.zone}
          active={gitZone.activeTab?.id === gitTab.id}
          interactive={interactive[gitZone.zone]}
          isOpen={gitZone.isOpen}
          hidden={contentHidden(gitZone.zone)}
          className={cn('absolute inset-0', gitZone.activeTab?.id !== gitTab.id && 'hidden')}
        >
          <React.Suspense fallback={null}>
            <ContextPanelHeaderSlotProvider value={headerSlotFor(gitZone.zone, gitZone.activeTab?.id === gitTab.id)}>
              {folderGonePane ?? (paneReady('git') ? <GitView
                isActive={gitZone.isOpen && gitZone.activeTab?.id === gitTab.id}
                diffScope={gitTab.diffScope ?? (gitTab.stagedDiff ? 'staged' : null)}
                onDiffScopeChange={handleGitScopeChange}
                targetFilePath={gitTab.targetPath}
              /> : null)}
            </ContextPanelHeaderSlotProvider>
          </React.Suspense>
        </ZonePane>
      ) : null}
      {diffTabs.map((tab) => {
        const active = diffZone.activeTab?.id === tab.id;
        return (
          <ZonePane
            key={tab.id}
            zone={diffZone.zone}
            active={active}
            interactive={interactive[diffZone.zone]}
            isOpen={diffZone.isOpen}
            hidden={contentHidden(diffZone.zone)}
            className={cn('absolute inset-0', !active && 'hidden')}
          >
            <React.Suspense fallback={null}>
              <ContextPanelHeaderSlotProvider value={headerSlotFor(diffZone.zone, active)}>
                {folderGonePane && !tab.targetDirectory ? folderGonePane : spacePreparing && !tab.targetDirectory ? <SpacePreparing /> : paneReady('diff') ? <DiffView
                  directory={tab.targetDirectory ?? draftSpaceDirectory}
                  visible={diffZone.isOpen && active}
                  hideStackedFileSidebar
                  stackedDefaultCollapsedAll
                  pinSelectedFileHeaderToTopOnNavigate
                  showOpenInEditorAction
                  diffScope={tab.diffScope ?? (tab.stagedDiff ? 'staged' : null)}
                  onDiffScopeChange={handleDiffScopeChange}
                  targetFilePath={tab.targetPath}
                  flushContent
                /> : null}
              </ContextPanelHeaderSlotProvider>
            </React.Suspense>
          </ZonePane>
        );
      })}
      {terminalTab ? (
        <ZonePane
          zone={terminalZone.zone}
          interactive={interactive[terminalZone.zone]}
          isOpen={terminalZone.isOpen}
          hidden={contentHidden(terminalZone.zone)}
          className={cn('absolute inset-0', terminalZone.activeTab?.mode === 'terminal' ? 'block' : 'hidden')}
        >
          <ContextPanelHeaderSlotProvider value={headerSlotFor(terminalZone.zone, terminalZone.activeTab?.mode === 'terminal')}>
            <ZoneSurfaceDragContext.Provider value={terminalDragOut}>
              {folderGonePane && !terminalTab.targetDirectory ? folderGonePane : <MemoTerminalView
                visible={terminalZone.isOpen && terminalZone.activeTab?.mode === 'terminal'}
                directory={terminalTab.targetDirectory}
                onLastTabClosed={handleLastTerminalTabClosed}
              />}
            </ZoneSurfaceDragContext.Provider>
          </ContextPanelHeaderSlotProvider>
        </ZonePane>
      ) : null}
      {walkthroughTab ? (
        <ZonePane
          zone={walkthroughZone.zone}
          interactive={interactive[walkthroughZone.zone]}
          isOpen={walkthroughZone.isOpen}
          hidden={contentHidden(walkthroughZone.zone)}
          className={cn('absolute inset-0', walkthroughZone.activeTab?.mode === 'walkthrough' ? 'block' : 'hidden')}
        >
          <React.Suspense fallback={null}>
            <ContextPanelHeaderSlotProvider value={headerSlotFor(walkthroughZone.zone, walkthroughZone.activeTab?.mode === 'walkthrough')}>
              {folderGonePane && !walkthroughTab.targetDirectory ? folderGonePane : <WalkthroughView directory={walkthroughTab.targetDirectory ?? effectiveDirectory} visible={walkthroughZone.isOpen && walkthroughZone.activeTab?.mode === 'walkthrough'} />}
            </ContextPanelHeaderSlotProvider>
          </React.Suspense>
        </ZonePane>
      ) : null}
      {pageTabs.map((tab) => {
        const pageZone = zoneFor(tab.mode);
        if (!seenPluginTabs.has(tab.id) || !tab.targetPath) return null;
        return (
          <ZonePane
            key={tab.id}
            zone={pageZone.zone}
            interactive={interactive[pageZone.zone]}
            isOpen={pageZone.isOpen}
            hidden={contentHidden(pageZone.zone)}
            className={cn('absolute inset-0', pageZone.activeTab?.id === tab.id ? 'block' : 'hidden')}
          >
            <SharedPageBody route={parseSharedPageTarget(tab.targetPath)} />
          </ZonePane>
        );
      })}
      {pluginTabs.map((tab) => {
        if (!isPluginContextPanelMode(tab.mode)) return null;
        const inSidebar = tab.id === sidebar?.tab.id;
        const pluginZone = zoneFor(tab.mode);
        if (!seenPluginTabs.has(tab.id)) return null;
        const guestId = pluginIdFromMode(tab.mode);
        const sharedSurface = surfaceGuestIds.has(guestId);
        const docking = surfaceDockings.get(guestId);
        const shown = inSidebar ? sidebarVisible : pluginZone.activeTab?.id === tab.id;
        const isOpen = inSidebar ? sidebarVisible : pluginZone.isOpen;
        const hidden = inSidebar ? !sidebarVisible : contentHidden(pluginZone.zone);
        const surfaceMounted = inSidebar || (shown && isOpen);
        if (sharedSurface && !docking && !surfaceMounted) return null;
        const paneVisibility = guestPaneVisibility(shown);
        return (
          <ZonePane
            key={tab.id}
            zone={inSidebar ? 'sidebar' : pluginZone.zone}
            interactive={inSidebar ? sidebarVisible : interactive[pluginZone.zone]}
            isOpen={isOpen}
            hidden={hidden}
            className={cn('absolute inset-0', paneVisibility.className)}
            inert={paneVisibility.inert}
          >
            <React.Suspense fallback={null}>
              <GuestPanelContent
                mode={tab.mode}
                sharedSurface={sharedSurface}
                docking={docking ?? null}
                surfaceMounted={surfaceMounted}
                machinePageShown={shown && !hidden}
                panelOpen={inSidebar ? sidebarVisible : Boolean(panelState && getZoneView(panelState, pluginZone.zone).isOpen) || isZoneDisplaced(directoryKey, pluginZone.zone)}
                pinnedDirectory={tab.targetDirectory ?? undefined}
                pinnedSessionId={tab.targetSessionId ?? undefined}
              />
            </React.Suspense>
          </ZonePane>
        );
      })}
    </>
  );
};

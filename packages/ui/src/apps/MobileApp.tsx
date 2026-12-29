import { flushSync } from 'react-dom';
import { OpenCodeCompatibilityGate } from '@/components/update/OpenCodeCompatibilityGate';
import React from 'react';

import { AboutSettings } from '@/components/sections/openchamber/AboutSettings';
import { OpenCodeUpdateToast } from '@/components/update/OpenCodeUpdateToast';
import { MobileAppUpdateToast } from '@/components/update/MobileAppUpdateToast';
import { ConfigUpdateOverlay } from '@/components/ui/ConfigUpdateOverlay';
import { Button } from '@/components/ui/button';
import { OpenChamberLogo } from '@/components/ui/OpenChamberLogo';
import { AppStartupOverlay } from '@/components/ui/AppStartupOverlay';
import { ChatView } from '@/components/views/ChatView';
import { PlanView } from '@/components/views/PlanView';
import { NodePlanView } from '@/components/views/NodePlanView';
import { SettingsView } from '@/components/views/SettingsView';
import { AppLinkConfirmDialog } from '@/components/chat/AppLinkConfirmDialog';
import { SnippetQuickCreateDialog } from '@/components/snippets/SnippetQuickCreateDialog';
import { GlobalQuestionDialogs } from '@/components/layout/GlobalQuestionDialogs';
import { useOnMachineCheckoutReveal } from '@/hooks/useMachineCheckoutNavigation';
import { OpenCodeTrustDialog } from '@/components/projects/OpenCodeTrustDialog';
import { SpaceAccessDialog } from '@/components/session/spaces/SpaceAccessDialog';
import { SpaceActionsSheet, SpaceDeleteDialog } from '@/components/session/spaces/SpaceActions';
import { SpaceApplyDialog } from '@/components/session/spaces/SpaceApplyDialog';
import { SpaceSetupOutputDialog } from '@/components/session/spaces/SpaceSetupOutput';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { RunOverview } from '@/components/multirun/RunOverview';
import { RuntimeAPIProvider } from '@/contexts/RuntimeAPIProvider';
import { useAuthSessionStore } from '@/lib/runtime-auth-expiry';
import { registerRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import { TooltipProvider } from '@/components/ui/tooltip';
import { MobileToaster } from './MobileToaster';
import { usePwaInstallPrompt } from '@/hooks/usePwaInstallPrompt';
import { usePushVisibilityBeacon } from '@/hooks/usePushVisibilityBeacon';
import { useInitializationRetry } from '@/hooks/useInitializationRetry';
import { useKeepScreenAwake } from '@/hooks/useKeepScreenAwake';
import { useMobileRuntimeReset } from '@/hooks/useMobileRuntimeReset';
import { useRouter } from '@/hooks/useRouter';
import { useTerminalSessionKeepalive } from '@/hooks/useTerminalSessionKeepalive';
import { useUpdatePolling } from '@/hooks/useUpdatePolling';
import { useWindowTitle } from '@/hooks/useWindowTitle';
import { useEnterprisePolicySync } from '@/hooks/useEnterprisePolicySync';
import { useRoutingSync } from '@/hooks/useRoutingSync';
import { useSourceControlProviderSync } from '@/hooks/useSourceControlProviderSync';
import { useTrackerProviderSync } from '@/hooks/useTrackerProviderSync';
import { useQuotaProviderSync } from '@/hooks/useQuotaProviderSync';
import { useAgentMemorySync } from '@/hooks/useAgentMemorySync';
import { useBrowserProviderSync } from '@/hooks/useBrowserProviderSync';
import { useGuestCatalogSync } from '@/hooks/useGuestCatalogSync';
import { useGuestMarksSync } from '@/hooks/useGuestMarksSync';
import { subscribeMobilePlanRequests, type MobilePlan } from './mobilePlanRequests';
import { opencodeClient } from '@/lib/opencode/client';
import type { RuntimeAPIs } from '@/lib/api/types';
import { isAppInBackground, subscribeAppActivity } from '@/lib/appActivity';
import { readTabletLayout, useOrientation, useTabletLayout } from '@/lib/device';
import { useHardwareKeyboard } from '@/lib/hardwareKeyboard';
import { useI18n } from '@/lib/i18n';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { captureRuntimeInstance, getRuntimeApiBaseUrl, subscribeRuntimeEndpointChanged, switchRuntimeEndpoint, MOBILE_DISCONNECTED_RUNTIME_KEY } from '@/lib/runtime-switch';
import { ServerUnavailableScreen } from '@/components/connection/ServerUnavailableScreen';
import { useServerAvailabilityStore } from '@/lib/serverAvailability';
import { hasReachedCurrentServer, useReachedCurrentServer } from '@/components/connection/connectionRecovery';
import { subscribeActiveRelayTunnelStatus } from '@/lib/relay/runtime-tunnel';
import { isRelayLimitReached } from '@/lib/relay/tunnel-client';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useAuthoritativeSessionCleanup } from '@/components/session/sidebar/list/useAuthoritativeSessionCleanup';
import { beginLastSessionRestore } from '@/sync/last-session-restore';
import { cn } from '@/lib/utils';
import { useConfigStore } from '@/stores/useConfigStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useSourceControlAuthStore } from '@/stores/useSourceControlAuthStore';
import { useSourceControlProviderRegistry } from '@/lib/source-control/providers/registry';
import { refreshTrackers } from '@/stores/useTrackerAuthStore';
import { useUIStore } from '@/stores/useUIStore';
import { useChatWidthAttribute } from '@/hooks/useChatWidthAttribute';
import { closeTopmostBackLayer } from '@/lib/mobileBackLayers';
import { useUpdateStore } from '@/stores/useUpdateStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { openSessionFromToast } from '@/sync/session-navigation';
import { SyncProvider } from '@/sync/sync-context';
import { toast } from '@/components/ui';

import { SyncAppEffects } from './AppEffects';
import { MobileAccountSheets } from './MobileAccountSheets';
import type { MobileConnectionNotice } from './MobileConnectionWelcome';
import { MobileConnectingSplash } from './MobileConnectingSplash';
import { autoConnectNoticeFor } from './autoConnectNotice';
import { MobileDisconnectedHome } from './MobileOfflinePages';
import { MobileHeader } from './MobileHeader';
import { MobileInstancesSurface } from './MobileInstancesSurface';
import { MobileSessionsSheet } from './MobileSessionsSheet';
import { MobileFullscreenSurface } from './MobileFullscreenSurface';
import { fileNameOf, sessionLineage } from './mobileFileRequest';
import { connectMobileSettingsNavigation, MOBILE_SETTINGS_PAGES } from './mobileSettingsNavigation';
import { UsageStatsView } from '@/components/views/usage/UsageStatsView';
import { ArchiveSessionsView } from '@/components/views/ArchiveView';
import { MobileSourceBoard } from '@/components/sourceBoard/SourceBoardView';
import { OverviewPage } from '@/components/overview/OverviewView';
import { ScheduledTasksView, type ScheduledTasksLeaveReason } from '@/components/session/ScheduledTasksDialog';
import { MobileWorkspaceDrawer } from './MobileWorkspaceDrawer';
import type { MobileChangesCommitRequest } from './mobileChangesCommitRequest';
import type { MobileChangesInitialDiff } from '@/hooks/useMobileChangesNavigation';
import { connectMobileWorkspaceOpener, MobileWorkspaceContext } from '@/lib/mobileWorkspaceTabs';
import { useMobileWorkspaceTab } from './useMobileWorkspaceTab';
import { GuestHosts } from '@/components/layout/GuestHosts';
import { useOpenGuestPage } from '@/hooks/useGuestSurfaces';
import { runAfterGuestPageLeave } from '@/lib/guests/page-dirty';
import { pluginModeFromId } from '@/lib/surfaces/modes';
import { MobileAppScope, type MobileAppActions } from './MobileAppScope';
import { autoConnectLastInstance, getAutoConnectTargetLabel, logMobileConnectEvent, reprobeActiveConnection, resumeMobileConnection, suppressAutoConnectUntilManualConnect, type AutoConnectOutcome } from './mobileConnections';
import { isCapacitorMobileApp, useAndroidParentSessionBack, useMobileBackHandlers, useMobileWebBackButton, useNativeMobileChrome, useNativeMobileLifecycle } from './mobileNativeChrome';
import { shellColumnClasses } from './mobileWindowTop';
import { isSameDevice } from './runtimeEndpointReset';
import { useAppFontEffects } from './useAppFontEffects';
import { useFontsReady } from './useFontsReady';
import { hasPendingSessionLink, useDeepLinkSource } from './deepLinkNavigation';
import { useMobileDeepLinkHandlers } from './useMobileDeepLinkHandlers';
import { useEdgeSwipe, type DrawerDragRef } from './useEdgeSwipe';
import { chatInsetsOfPanels, useMobileChatInsets } from '@/lib/mobileChatInsets';
import { useNativePushRegistration } from './useNativePushRegistration';
import { useUnreachableRouteRecheck } from '@/hooks/useUnreachableRouteRecheck';
import { useNativeWidgetSync } from './useNativeWidgetSync';
import { IpadSidebarResizeHandle } from './IpadSidebarResizeHandle';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import {
  IPAD_LEFT_SIDEBAR_WIDTH,
  IPAD_RIGHT_SIDEBAR_WIDTH,
  IPAD_WORKSPACE_SIDEBAR_MAX_WIDTH,
  useIpadPanelSlide,
  useIpadSidebarResize,
} from './ipadSidebarResize';
import { SharedPageView } from '@/components/chat/sharePages/inbox/SharedPageView';
import { sharedPageTarget, type SharedPageRoute } from '@/components/chat/sharePages/pageRoute';
import { focusChatInput } from '@/components/chat/composer/editor/dom';
import { LazyPluginPane } from '@/components/layout/LazyPluginPane';

type MobileAppProps = {
  apis: RuntimeAPIs;
};

const NATIVE_RESUME_SYNC_EVENT_THROTTLE_MS = 1_000;

type MobileSurface = 'archive' | 'board' | 'overview' | 'instances' | 'scheduled' | 'settings' | 'update' | 'usage';

const MobileShell: React.FC<{
  activeSurface: MobileSurface | null;
  setActiveSurface: React.Dispatch<React.SetStateAction<MobileSurface | null>>;
  onActiveConnectionDeleted: () => void;
}> = ({ activeSurface, setActiveSurface, onActiveConnectionDeleted }) => {
  const { t, direction } = useI18n();
  useTerminalSessionKeepalive();
  const [sessionsSheetOpen, setSessionsSheetOpen] = React.useState(false);
  React.useEffect(() => useSessionUIStore.subscribe((state, prev) => {
    if (state.currentSessionId && state.currentSessionId !== prev.currentSessionId) {
      useUIStore.getState().setRunOverviewKey(null);
    }
  }), []);
  const runOverviewOpen = useUIStore((state) => state.runOverviewKey !== null);
  React.useEffect(() => {
    if (runOverviewOpen) setSessionsSheetOpen(false);
  }, [runOverviewOpen]);
  const [workspaceOpen, setWorkspaceOpen] = React.useState(false);
  const { workspaceTab, setWorkspaceTab, openWorkspace, lead } = useMobileWorkspaceTab(setWorkspaceOpen);
  const [openPlan, setOpenPlan] = React.useState<MobilePlan | null>(null);
  const [openReceivedPage, setOpenReceivedPage] = React.useState<{ route: SharedPageRoute; title: string } | null>(null);

  const [settingsInitialMobileStage, setSettingsInitialMobileStage] = React.useState<'nav' | 'page-content'>('nav');
  const [changesRequest, setChangesRequest] = React.useState<{ diff: MobileChangesInitialDiff } | { commit: MobileChangesCommitRequest } | null>(null);
  const pendingChangesDiff = changesRequest && 'diff' in changesRequest ? changesRequest.diff : null;
  const pendingChangesCommit = changesRequest && 'commit' in changesRequest ? changesRequest.commit : null;
  const openGuestPageId = useUIStore((state) => state.openGuestPageId);
  const guestPage = useOpenGuestPage(openGuestPageId);
  React.useEffect(() => {
    if (openGuestPageId && !guestPage) useUIStore.getState().forceCloseGuestPage(openGuestPageId);
  }, [guestPage, openGuestPageId]);
  const closeGuestPage = React.useCallback(() => useUIStore.getState().setOpenGuestPage(null), []);
  const updateAvailable = useUpdateStore((state) => state.available);
  const updateRuntimeType = useUpdateStore((state) => state.runtimeType);
  const showCapacitorOnlyFeatures = React.useMemo(() => isCapacitorMobileApp(), []);

  const closeSurface = React.useCallback(() => {
    setActiveSurface(null);
    setOpenPlan(null);
  }, [setActiveSurface]);

  const openSurface = React.useCallback((surface: MobileSurface) => {
    setActiveSurface(surface);
  }, [setActiveSurface]);

  const closeWorkspace = React.useCallback(() => {
    setWorkspaceOpen(false);
  }, []);

  const openSettingsSurface = React.useCallback((stage: 'nav' | 'page-content') => {
    setSettingsInitialMobileStage(stage);
    openSurface('settings');
  }, [openSurface]);

  React.useEffect(
    () => connectMobileSettingsNavigation(MOBILE_SETTINGS_PAGES, openSettingsSurface),
    [openSettingsSurface],
  );

  const { enabled: isTabletLayout, roomyForPanels, roomyForOnePanel } = useTabletLayout();
  const persistentSidebar = roomyForPanels || roomyForOnePanel;
  const orientation = useOrientation();
  const isPortrait = orientation === 'portrait';
  const hasHardwareKeyboard = useHardwareKeyboard();
  const [sidebarOpen, setSidebarOpen] = React.useState(() => {
    const layout = readTabletLayout();
    return layout.roomyForPanels || layout.roomyForOnePanel;
  });
  useOnMachineCheckoutReveal(() => {
    closeSurface();
    if (isTabletLayout) setSidebarOpen(true);
    else setSessionsSheetOpen(true);
  });
  const toggleSidebar = React.useCallback(() => {
    setSidebarOpen((current: boolean) => !current);
  }, []);
  const wasTabletLayoutRef = React.useRef(isTabletLayout);
  React.useEffect(() => {
    if (!isTabletLayout) setSidebarOpen(false);
    else if (!wasTabletLayoutRef.current && !workspaceOpen) setSidebarOpen(true);
    wasTabletLayoutRef.current = isTabletLayout;
  }, [isTabletLayout, workspaceOpen]);
  const openFilesSurface = React.useCallback(() => {
    setChangesRequest(null);
    setWorkspaceTab('files');
    setWorkspaceOpen(true);
  }, []);
  React.useEffect(() => subscribeOpenchamberEvents((event) => {
    if (event.type !== 'file-open-request') return;
    const directory = event.directory ?? useDirectoryStore.getState().currentDirectory;
    if (!directory) return;
    const showFile = () => {
      useUIStore.getState().openContextFile(directory, event.path);
      openFilesSurface();
    };
    const { sessionId } = event;
    if (!sessionId) {
      showFile();
      return;
    }
    const readSession = async (id: string) => useGlobalSessionsStore.getState().entityById.get(id)
      ?? await opencodeClient.getSession(id).catch(() => null);
    void sessionLineage(sessionId, readSession).then((lineage) => {
      const isViewed = () => {
        const { currentSessionId } = useSessionUIStore.getState();
        return currentSessionId === sessionId || lineage.some((session) => session.id === currentSessionId);
      };
      if (isViewed()) {
        showFile();
        return;
      }
      const title = lineage[0]?.title;
      toast.info(fileNameOf(event.path), {
        id: `file-open-${sessionId}:${event.path}`,
        description: title
          ? t('chat.fileOpenRequest.toast.description', { session: title })
          : t('chat.fileOpenRequest.toast.descriptionUntitled'),
        action: {
          label: t('chat.fileOpenRequest.toast.openSession'),
          onClick: () => {
            openSessionFromToast(sessionId, directory);
            closeSurface();
            setSessionsSheetOpen(false);
            if (isViewed()) showFile();
          },
        },
      });
    });
  }), [closeSurface, openFilesSurface, t]);
  React.useEffect(() => subscribeMobilePlanRequests(setOpenPlan), []);
  const openChangesSurface = React.useCallback((diff: MobileChangesInitialDiff | null = null) => {
    setChangesRequest(diff ? { diff } : null);
    setWorkspaceTab('changes');
    setWorkspaceOpen(true);
  }, []);
  React.useEffect(() => {
    let mounted = true;
    const disconnect = connectMobileWorkspaceOpener((request, revalidate) => runAfterGuestPageLeave(() => {
      if (!mounted) return false;
      closeGuestPage(); if (request.tab !== 'changes' && request.closeSurface) closeSurface();
      if (request.tab === 'changes' && request.commit) setChangesRequest({ commit: { scope: 'commit', directory: request.commit.directory } });
      setWorkspaceTab(request.tab);
      setWorkspaceOpen(true);
      return true;
    }, revalidate));
    return () => {
      mounted = false;
      disconnect();
    };
  }, [closeGuestPage, closeSurface]);
  const leftResize = useIpadSidebarResize('left', 'openchamber.ipad.leftSidebarWidth', IPAD_LEFT_SIDEBAR_WIDTH);
  const rightResize = useIpadSidebarResize(
    'right',
    'openchamber.ipad.rightSidebarWidth',
    IPAD_RIGHT_SIDEBAR_WIDTH,
    IPAD_WORKSPACE_SIDEBAR_MAX_WIDTH,
  );
  const workspaceAsPanel = roomyForPanels || roomyForOnePanel;
  const displacedPanelRef = React.useRef<'sidebar' | 'workspace' | null>(null);
  const previousPanelsRef = React.useRef({ sidebarOpen, workspaceOpen });
  React.useLayoutEffect(() => {
    const previous = previousPanelsRef.current;
    previousPanelsRef.current = { sidebarOpen, workspaceOpen };
    if (!roomyForOnePanel) {
      const displaced = displacedPanelRef.current;
      displacedPanelRef.current = null;
      if (roomyForPanels && displaced === 'sidebar') setSidebarOpen(true);
      else if (roomyForPanels && displaced === 'workspace') setWorkspaceOpen(true);
      return;
    }
    const sidebarOpened = sidebarOpen && !previous.sidebarOpen;
    const workspaceOpened = workspaceOpen && !previous.workspaceOpen;
    if (sidebarOpen && workspaceOpen) {
      if (sidebarOpened && !workspaceOpened) {
        displacedPanelRef.current = 'workspace';
        setWorkspaceOpen(false);
      } else {
        displacedPanelRef.current = 'sidebar';
        setSidebarOpen(false);
      }
      return;
    }
    if (!workspaceOpen && previous.workspaceOpen && displacedPanelRef.current === 'sidebar') {
      displacedPanelRef.current = null;
      setSidebarOpen(true);
    } else if (!sidebarOpen && previous.sidebarOpen && displacedPanelRef.current === 'workspace') {
      displacedPanelRef.current = null;
      setWorkspaceOpen(true);
    }
  }, [roomyForOnePanel, roomyForPanels, sidebarOpen, workspaceOpen]);
  const leftSlide = useIpadPanelSlide(isTabletLayout && sidebarOpen);
  const workspaceSlide = useIpadPanelSlide(workspaceAsPanel && workspaceOpen);
  const workspaceDisplaced = roomyForOnePanel && sidebarOpen;
  const sidebarDisplaced = roomyForOnePanel && workspaceOpen;
  const workspacePanelWidth = workspaceAsPanel && workspaceSlide.placed && !workspaceDisplaced ? rightResize.width : 0;
  const columns = shellColumnClasses({
    sidebar: { open: isTabletLayout && sidebarOpen, isResizing: leftResize.isResizing },
    workspace: { open: workspacePanelWidth > 0, asPanel: workspaceAsPanel, isResizing: rightResize.isResizing, inPlace: workspaceSlide.inPlace },
  });
  const sidebarWidth = isTabletLayout && leftSlide.placed && !sidebarDisplaced ? leftResize.width : 0;
  const offStart = direction === 'rtl' ? '100%' : '-100%';
  const offEnd = direction === 'rtl' ? '-100%' : '100%';

  React.useEffect(() => {
    useMobileChatInsets.setState(chatInsetsOfPanels(sidebarWidth, workspacePanelWidth, direction));
    return () => useMobileChatInsets.setState({ left: 0, right: 0 });
  }, [direction, sidebarWidth, workspacePanelWidth]);

  useChatWidthAttribute();

  React.useEffect(() => {
    if (typeof document === 'undefined') return;
    const keep = isTabletLayout && (isPortrait || hasHardwareKeyboard);
    const root = document.documentElement;
    root.classList.toggle('oc-keep-draft-starters', keep);
    return () => root.classList.remove('oc-keep-draft-starters');
  }, [hasHardwareKeyboard, isTabletLayout, isPortrait]);

  const showChat = useMobileDeepLinkHandlers({
    isTabletLayout, workspaceAsPanel, setSidebarOpen, setSessionsSheetOpen, setWorkspaceTab, setWorkspaceOpen, setOpenReceivedPage,
    openSurface, openFilesSurface, openChangesSurface, openSettingsSurface, closeSurface, closeGuestPage, closeWorkspace,
  });
  const mobileActions = React.useMemo<MobileAppActions>(() => ({
    showChat,
    openChanges: ({ diffPath, staged, scope, turnId, sessionId, directory } = {}) => {
      openChangesSurface(diffPath ? { path: diffPath, staged: staged === true, scope, turnId, sessionId, directory } : null);
    },
    openFiles: () => openFilesSurface(),
    openSourceBoard: () => openSurface('board'),
    openPlan: setOpenPlan,
    openSharedPage: (route, title) => setOpenReceivedPage({ route, title }),
  }), [showChat, openChangesSurface, openFilesSurface, openSurface]);

  const chatMainRef = React.useRef<HTMLElement>(null);
  const sessionsDrag: DrawerDragRef = React.useRef(null);
  const workspaceDrag: DrawerDragRef = React.useRef(null);
  const openSessionsFromEdge = () => {
    if (isTabletLayout) setSidebarOpen(true);
    else setSessionsSheetOpen(true);
  };
  const openWorkspaceFromEdge = () => openWorkspace();
  useEdgeSwipe(chatMainRef, {
    tablet: isTabletLayout,
    enabled: isTabletLayout || !(sessionsSheetOpen || workspaceOpen || activeSurface || openPlan || openReceivedPage || guestPage),
    onLeftDrag: (offset) => (direction === 'rtl' ? workspaceDrag : sessionsDrag).current?.(offset),
    onRightDrag: (offset) => (direction === 'rtl' ? sessionsDrag : workspaceDrag).current?.(offset),
    onLeftEdgeSwipe: direction === 'rtl' ? openWorkspaceFromEdge : openSessionsFromEdge,
    onRightEdgeSwipe: direction === 'rtl' ? openSessionsFromEdge : openWorkspaceFromEdge,
  });

  const { settingsBackRef, previewBackRef, parentSessionBackRef, registerSettingsBackHandler, registerPreviewBackHandler, registerParentSessionBack } = useMobileBackHandlers();

  const handleNativeBack = React.useCallback(() => {
    if (closeTopmostBackLayer()) {
      return true;
    }
    if (openReceivedPage) {
      setOpenReceivedPage(null);
      return true;
    }
    if (openPlan) {
      setOpenPlan(null);
      return true;
    }
    if (activeSurface === 'settings' && settingsBackRef.current?.()) {
      return true;
    }
    if (activeSurface) {
      closeSurface();
      return true;
    }
    if (guestPage) {
      closeGuestPage();
      return true;
    }
    if (workspaceOpen) {
      if (workspaceTab === 'preview' && previewBackRef.current?.()) return true;
      closeWorkspace();
      return true;
    }
    if (sessionsSheetOpen) {
      setSessionsSheetOpen(false);
      return true;
    }
    return false;
  }, [activeSurface, closeGuestPage, closeSurface, closeWorkspace, guestPage, openPlan, openReceivedPage, previewBackRef, sessionsSheetOpen, settingsBackRef, workspaceOpen, workspaceTab]);

  useAndroidParentSessionBack(handleNativeBack, parentSessionBackRef);

  useMobileWebBackButton(handleNativeBack, Boolean(openPlan || openReceivedPage || guestPage || activeSurface || workspaceOpen || sessionsSheetOpen));

  const showUpdateItem = !showCapacitorOnlyFeatures
    && updateAvailable
    && (updateRuntimeType === 'desktop' || updateRuntimeType === 'web');

  const surfaceVariant = isTabletLayout ? 'dialog' as const : 'fullscreen' as const;

  const overviewAvailable = useUIStore((state) => state.overviewFeatureAvailable);
  const sessionsFooter = React.useMemo(
    () => ({
      instanceLabel: showCapacitorOnlyFeatures ? getAutoConnectTargetLabel() : null,
      onOpenInstances: showCapacitorOnlyFeatures ? () => openSurface('instances') : undefined,
      onOpenSettings: () => openSettingsSurface('nav'),
      onOpenUsage: () => openSurface('usage'),
      onOpenScheduled: () => openSurface('scheduled'),
      onOpenArchive: () => openSurface('archive'),
      onOpenOverview: overviewAvailable ? () => openSurface('overview') : undefined,
      onOpenSourceBoard: () => openSurface('board'),
      onOpenUpdate: showUpdateItem ? () => openSurface('update') : undefined,
    }),
    [openSettingsSurface, openSurface, overviewAvailable, showCapacitorOnlyFeatures, showUpdateItem],
  );

  const leaveScheduledTasks = React.useCallback((reason: ScheduledTasksLeaveReason) => {
    closeSurface();
    setSessionsSheetOpen(false);
    if (reason === 'file') openFilesSurface();
  }, [closeSurface, openFilesSurface]);

  const leaveSourceBoard = React.useCallback(() => {
    closeSurface();
    setSessionsSheetOpen(false);
  }, [closeSurface]);

  const leaveOverview = React.useCallback(() => {
    closeSurface();
    setSessionsSheetOpen(false);
    if (isTabletLayout && !persistentSidebar) setSidebarOpen(false);
  }, [closeSurface, isTabletLayout, persistentSidebar]);

  const leaveArchive = React.useCallback(() => {
    closeSurface();
    setSessionsSheetOpen(false);
    if (isTabletLayout && !persistentSidebar) setSidebarOpen(false);
  }, [closeSurface, isTabletLayout, persistentSidebar]);


  return (
    <MobileAppScope actions={mobileActions}>
      <div
        className="oc-mobile-app-shell main-content-safe-area oc-side-safe-area flex h-[100dvh] flex-row bg-background text-foreground"
        data-page-scroll-lock="true" data-theme-part="backdrop"
      >
        {isTabletLayout ? (
          <aside
            ref={leftResize.asideRef}
            className={cn(
              'oc-ipad-sidebar relative flex h-full shrink-0 flex-col overflow-hidden',
            )}
            style={{
              width: sidebarWidth,
              minWidth: sidebarWidth,
              maxWidth: sidebarWidth,
              ['--oc-ipad-sidebar-width' as string]: `${leftResize.width}px`,
              overflowX: 'clip',
            }}
            aria-hidden={!sidebarOpen}
            data-page-scroll-lock="true"
          >
            <div
              className={columns.sidebar}
              style={{ width: 'var(--oc-ipad-sidebar-width)', overflowX: 'hidden', paddingTop: 'var(--oc-mobile-header-top, 0px)', translate: leftSlide.inPlace ? undefined : offStart }}
            >
              <ErrorBoundary>
                <MobileSessionsSheet
                  open={leftSlide.placed}
                  variant="sidebar"
                  onOpenChange={(value) => {
                    if (!value && !persistentSidebar) setSidebarOpen(false);
                  }}
                  footer={sessionsFooter}
                />
              </ErrorBoundary>
            </div>
            {sidebarOpen ? (
              <IpadSidebarResizeHandle
                side="left"
                isResizing={leftResize.isResizing}
                ariaLabel={t('sidebar.resize.leftPanelAria')}
                handleProps={leftResize.handleProps}
              />
            ) : null}
          </aside>
        ) : null}

        <div className="flex h-full min-w-0 flex-1 flex-col" data-page-scroll-lock="true">
          <div className={columns.header}>
            <MobileHeader
              onOpenSessions={() => (isTabletLayout ? toggleSidebar() : setSessionsSheetOpen(true))}
              onOpenWorkspace={openWorkspace}
              compactTitle={isTabletLayout}
            />
          </div>
          <main ref={chatMainRef} className="relative min-h-0 flex-1 overflow-hidden" data-page-scroll-lock="true">
            <div className="h-full w-full">
              <ErrorBoundary>
                <MobileWorkspaceContext.Provider value={workspaceOpen ? workspaceTab : null}>
                  <ChatView registerParentSessionBack={registerParentSessionBack} />
                </MobileWorkspaceContext.Provider>
              </ErrorBoundary>
            </div>
            <ErrorBoundary><RunOverview /></ErrorBoundary>
          </main>
        </div>

        {!isTabletLayout ? (
          <MobileSessionsSheet
            open={sessionsSheetOpen}
            dragRef={sessionsDrag}
            onOpenChange={setSessionsSheetOpen}
            footer={sessionsFooter}
          />
        ) : null}

        <aside
          ref={rightResize.asideRef}
          className={cn(
            'relative flex h-full shrink-0 flex-col overflow-hidden',
          )}
          style={{
            width: workspacePanelWidth,
            minWidth: workspacePanelWidth,
            maxWidth: workspacePanelWidth,
            ['--oc-ipad-sidebar-width' as string]: `${rightResize.width}px`,
            overflowX: 'clip',
          }}
          aria-hidden={!workspacePanelWidth}
          data-page-scroll-lock="true"
        >
          <div
            className={columns.workspace}
            style={{ width: 'var(--oc-ipad-sidebar-width)', overflowX: 'hidden', paddingTop: 'var(--oc-mobile-header-top, 0px)', translate: workspaceSlide.inPlace ? undefined : offEnd }}
          >
            <ErrorBoundary>
              <MobileWorkspaceDrawer
                dragRef={isTabletLayout ? undefined : workspaceDrag}
                open={workspaceAsPanel ? workspaceSlide.placed : workspaceOpen} closing={!workspaceOpen}
                onClose={closeWorkspace}
                tab={workspaceTab}
                lead={lead}
                onTabChange={setWorkspaceTab}
                registerPreviewBackHandler={registerPreviewBackHandler}
                pendingChangesDiff={pendingChangesDiff}
                pendingChangesCommit={pendingChangesCommit}
                onOpenPlan={setOpenPlan}
                onOpenReceivedPage={setOpenReceivedPage}
                variant={workspaceAsPanel ? 'panel' : 'drawer'} covered={workspaceAsPanel ? workspaceDisplaced : Boolean(openPlan || openReceivedPage || guestPage || activeSurface)}
              />
            </ErrorBoundary>
          </div>
          {workspaceAsPanel && workspaceOpen ? (
            <IpadSidebarResizeHandle
              side="right"
              isResizing={rightResize.isResizing}
              ariaLabel={t('sidebar.resize.rightPanelAria')}
              handleProps={rightResize.handleProps}
            />
          ) : null}
        </aside>

        {openPlan ? (
          <MobileFullscreenSurface
            open
            variant={surfaceVariant}
            onClose={() => setOpenPlan(null)}
            ariaLabel={openPlan.title}
            title={openPlan.title}
          >
            <ErrorBoundary>
              {openPlan.nodePlan ? <NodePlanView plan={openPlan.nodePlan} /> : <PlanView
                savedProjectPlan={{ projectRef: openPlan.projectRef, planId: openPlan.id }}
                onClose={() => setOpenPlan(null)}
                onNavigatedToChat={() => {
                  closeSurface();
                  closeWorkspace();
                }}
              />}
            </ErrorBoundary>
          </MobileFullscreenSurface>
        ) : null}

        {openReceivedPage ? (
          <SharedPageView
            key={sharedPageTarget(openReceivedPage.route)}
            route={openReceivedPage.route}
            title={openReceivedPage.title}
            variant={surfaceVariant}
            onClose={() => setOpenReceivedPage(null)}
            onAddedToChat={() => {
              flushSync(() => {
                setOpenReceivedPage(null);
                closeWorkspace();
              });
              const pill = document.querySelector<HTMLElement>('[data-composer-morph-prompt="true"]');
              if (pill) pill.click();
              else focusChatInput();
            }}
            onOpenedChat={() => {
              setOpenReceivedPage(null);
              closeWorkspace();
            }}
          />
        ) : null}

        {guestPage ? (
          <MobileFullscreenSurface
            open
            variant={surfaceVariant}
            dialogAlign="app"
            onClose={closeGuestPage}
            ariaLabel={guestPage.pageTitle ?? guestPage.name}
            title={guestPage.pageTitle ?? guestPage.name}
            disableEscapeDismiss
          >
            <ErrorBoundary>
              <React.Suspense fallback={null}>
                <LazyPluginPane key={guestPage.id} mode={pluginModeFromId(guestPage.id)} surface="page" item={null} onDismiss={() => { if (useUIStore.getState().openGuestPageId === guestPage.id) closeGuestPage(); }} />
              </React.Suspense>
            </ErrorBoundary>
          </MobileFullscreenSurface>
        ) : null}

        <ErrorBoundary><GuestHosts /></ErrorBoundary>

        {activeSurface === 'instances' && showCapacitorOnlyFeatures ? (
          <MobileFullscreenSurface
            open
            variant={surfaceVariant}
            dialogAlign="app"
            onClose={closeSurface}
            ariaLabel={t('mobile.menu.instances')}
            title={t('mobile.menu.instances')}
          >
            <MobileInstancesSurface
              onConnect={closeSurface}
              onActiveConnectionDeleted={onActiveConnectionDeleted}
            />
          </MobileFullscreenSurface>
        ) : null}

        {activeSurface === 'settings' ? (
          <MobileFullscreenSurface
            open
            variant={surfaceVariant}
            dialogAlign="app"
            onClose={closeSurface}
            ariaLabel={t('mobile.menu.settings')}
            headerless
          >
            <ErrorBoundary>
              <SettingsView
                forceMobile
                isWindowed
                initialMobileStage={settingsInitialMobileStage}
                registerBackHandler={registerSettingsBackHandler}
                visiblePageSlugs={[...MOBILE_SETTINGS_PAGES]}
                onClose={closeSurface}
              />
            </ErrorBoundary>
          </MobileFullscreenSurface>
        ) : null}

        {activeSurface === 'usage' ? (
          <MobileFullscreenSurface
            open
            variant={surfaceVariant}
            dialogAlign="app"
            onClose={closeSurface}
            ariaLabel={t('usageStats.title')}
            title={t('usageStats.title')}
          >
            <ErrorBoundary>
              <UsageStatsView />
            </ErrorBoundary>
          </MobileFullscreenSurface>
        ) : null}

        {activeSurface === 'scheduled' ? (
          <MobileFullscreenSurface
            open
            variant={surfaceVariant}
            dialogAlign="app"
            onClose={closeSurface}
            ariaLabel={t('sessions.scheduledTasks.dialog.title')}
            title={t('sessions.scheduledTasks.dialog.title')}
          >
            <ErrorBoundary>
              <ScheduledTasksView layout="mobile" onLeave={leaveScheduledTasks} />
            </ErrorBoundary>
          </MobileFullscreenSurface>
        ) : null}

        {activeSurface === 'board' ? (
          <MobileFullscreenSurface
            open
            variant={surfaceVariant}
            dialogAlign="app"
            onClose={closeSurface}
            ariaLabel={t('sourceBoard.title')}
            headerless
          >
            <ErrorBoundary>
              <MobileSourceBoard onLeave={leaveSourceBoard} onClose={closeSurface} />
            </ErrorBoundary>
          </MobileFullscreenSurface>
        ) : null}

        {activeSurface === 'overview' && overviewAvailable ? (
          <MobileFullscreenSurface
            open
            variant={surfaceVariant}
            dialogAlign="app"
            onClose={closeSurface}
            ariaLabel={t('overview.title')}
            title={t('overview.title')}
          >
            <ErrorBoundary>
              <OverviewPage layout="mobile" onLeave={leaveOverview} />
            </ErrorBoundary>
          </MobileFullscreenSurface>
        ) : null}

        {activeSurface === 'archive' ? (
          <MobileFullscreenSurface
            open
            variant={surfaceVariant}
            dialogAlign="app"
            onClose={closeSurface}
            ariaLabel={t('sessions.archivePage.title')}
            title={t('sessions.archivePage.title')}
          >
            <ErrorBoundary>
              <ArchiveSessionsView layout="mobile" onLeave={leaveArchive} />
            </ErrorBoundary>
          </MobileFullscreenSurface>
        ) : null}

        {activeSurface === 'update' ? (
          <MobileFullscreenSurface
            open
            variant={surfaceVariant}
            dialogAlign="app"
            onClose={closeSurface}
            ariaLabel={t('mobile.menu.update')}
            title={t('mobile.menu.update')}
          >
            <ErrorBoundary>
              <ScrollableOverlay outerClassName="h-full" className="px-5 py-4" disableHorizontal>
                <AboutSettings initialUpdateDialogOpen />
              </ScrollableOverlay>
            </ErrorBoundary>
          </MobileFullscreenSurface>
        ) : null}
      </div>
    </MobileAppScope>
  );
};

function MobileAppContent({ apis, hasRuntimeEndpoint }: MobileAppProps & { hasRuntimeEndpoint: boolean }) {
  const isolatedSpacesEnabled = useUIStore((state) => state.isolatedSpacesEnabled);
  const { t } = useI18n();
  const initializeApp = useConfigStore((state) => state.initializeApp);
  const isInitialized = useConfigStore((state) => state.isInitialized);
  const isConnected = useConfigStore((state) => state.isConnected);
  const connectionPhase = useConfigStore((state) => state.connectionPhase);
  const connectionCheckFailed = useConfigStore((state) => state.lastInitFailure !== null);
  const openCodeUnavailable = useServerAvailabilityStore((state) => state.unavailable === 'opencode');
  const reachedCurrentServer = useReachedCurrentServer();
  const providersCount = useConfigStore((state) => state.providers.length);
  const agentsCount = useConfigStore((state) => state.agents.length);
  const loadProviders = useConfigStore((state) => state.loadProviders);
  const loadAgents = useConfigStore((state) => state.loadAgents);
  const currentDirectory = useDirectoryStore((state) => state.currentDirectory);
  const error = useSessionUIStore((state) => state.error);
  const clearError = useSessionUIStore((state) => state.clearError);
  const setIsMobile = useUIStore((state) => state.setIsMobile);
  const refreshSourceControlAuth = useSourceControlAuthStore((state) => state.refreshAll);
  const refreshSourceControlProviders = useSourceControlProviderRegistry((state) => state.refresh);
  const authoritativeSessions = useGlobalSessionsStore((state) => state.authoritativeSessions);
  const cleanupSessions = React.useMemo(() => authoritativeSessions ?? [], [authoritativeSessions]);
  useAuthoritativeSessionCleanup({
    hasAuthoritativeGlobalSessions: authoritativeSessions != null,
    sessions: cleanupSessions,
  });
  const [connectionEpoch, setConnectionEpoch] = React.useState(0);
  const [runtimeEndpointEpoch, setRuntimeEndpointEpoch] = React.useState(0);
  const [activeSurface, setActiveSurface] = React.useState<MobileSurface | null>(null);
  const [showConnectionRecovery, setShowConnectionRecovery] = React.useState(false);
  const [autoConnectPhase, setAutoConnectPhase] = React.useState<'pending' | 'attempting' | 'done'>('pending');
  const [autoConnectNotice, setAutoConnectNotice] = React.useState<MobileConnectionNotice | null>(null);
  const [, bumpTransportSwitch] = React.useReducer((count: number) => count + 1, 0);
  const isNativeMobileApp = React.useMemo(() => isCapacitorMobileApp(), []);
  const lastNativeResumeSyncEventAtRef = React.useRef(0);
  const nativeResumeValidationSeqRef = React.useRef(0);

  const retryAutoConnectWithNotice = React.useCallback(async (label: string | null, isCancelled: () => boolean) => {
    setAutoConnectNotice(label ? { kind: 'connecting', label } : null);
    const outcome = await autoConnectLastInstance({ fast: false, skipIfConnected: true })
      .catch((): AutoConnectOutcome => ({ status: 'no-candidate' }));
    if (!isCancelled()) setAutoConnectNotice(getRuntimeApiBaseUrl() ? null : autoConnectNoticeFor(outcome));
  }, []);

  const handleNativeResume = React.useCallback(async () => {
    const validationSeq = ++nativeResumeValidationSeqRef.current;
    if (!getRuntimeApiBaseUrl()) {
      logMobileConnectEvent('resume:auto-connect', {});
      void autoConnectLastInstance();
      return;
    }
    logMobileConnectEvent('resume:reprobe', {});
    const warm = hasReachedCurrentServer();
    const isCurrentRuntime = captureRuntimeInstance();
    const stillCurrent = () => nativeResumeValidationSeqRef.current === validationSeq && isCurrentRuntime();
    const now = Date.now();
    if (now - lastNativeResumeSyncEventAtRef.current >= NATIVE_RESUME_SYNC_EVENT_THROTTLE_MS) {
      lastNativeResumeSyncEventAtRef.current = now;
      window.dispatchEvent(new Event('openchamber:system-resume'));
    }
    const outcome = await resumeMobileConnection(warm, stillCurrent);
    if (outcome === 'switched' || outcome === 'retained' || outcome === 'superseded' || !stillCurrent()) return;
    if (outcome === 'unchanged') {
      void initializeApp();
      void refreshSourceControlProviders(apis.sourceControl);
      void refreshSourceControlAuth(apis.sourceControl, { force: true });
      void refreshTrackers(apis.trackers);
      if (providersCount === 0) void loadProviders({ source: 'mobileApp:nativeResume' });
      if (agentsCount === 0) void loadAgents({ source: 'mobileApp:nativeResume' });
    } else if (outcome !== 'unreachable' || !hasReachedCurrentServer()) {
      if (outcome === 'needs-login' || outcome === 'relay-limit') {
        setAutoConnectNotice({ kind: outcome === 'needs-login' ? 'auth-expired' : outcome, label: getAutoConnectTargetLabel() ?? '' });
      }
      logMobileConnectEvent('resume:disconnect', { reason: outcome });
      switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: MOBILE_DISCONNECTED_RUNTIME_KEY });
      setConnectionEpoch((value) => value + 1);
    }
  }, [agentsCount, apis.sourceControl, apis.trackers, initializeApp, loadAgents, loadProviders, providersCount, refreshSourceControlAuth, refreshSourceControlProviders]);

  useNativeMobileChrome();
  useNativeMobileLifecycle(handleNativeResume);
  useUnreachableRouteRecheck(isNativeMobileApp ? handleNativeResume : null);

  React.useEffect(() => {
    if (!isNativeMobileApp) return;
    let timer: number | undefined;
    const handleOnline = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => handleNativeResume(), 1500);
    };
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.clearTimeout(timer);
    };
  }, [isNativeMobileApp, handleNativeResume]);

  React.useEffect(() => {
    if (!isNativeMobileApp) return;
    return useAuthSessionStore.subscribe((store, previous) => {
      if (store.state === 'expired' && previous.state !== 'expired') {
        handleNativeResume();
        useAuthSessionStore.getState().markAuthenticated();
      }
    });
  }, [isNativeMobileApp, handleNativeResume]);

  React.useEffect(() => {
    if (!isNativeMobileApp) return;
    return subscribeActiveRelayTunnelStatus((status) => {
      if (isRelayLimitReached(status)) handleNativeResume();
    });
  }, [isNativeMobileApp, handleNativeResume]);

  React.useEffect(() => {
    registerRuntimeAPIs(apis);
    return () => registerRuntimeAPIs(null);
  }, [apis]);

  React.useEffect(() => {
    return subscribeRuntimeEndpointChanged((detail) => {
      if (isSameDevice(detail)) {
        bumpTransportSwitch();
        return;
      }
      setActiveSurface(null);
      setRuntimeEndpointEpoch((epoch) => epoch + 1);
      setConnectionEpoch((epoch) => epoch + 1);
    });
  }, []);

  React.useEffect(() => {
    if (!isNativeMobileApp || isConnected || getRuntimeApiBaseUrl()) {
      setAutoConnectPhase('done');
      return;
    }
    let cancelled = false;
    setAutoConnectPhase('attempting');
    void (async () => {
      const outcome = await autoConnectLastInstance()
        .catch((): AutoConnectOutcome => ({ status: 'no-candidate' }));
      if (cancelled) return;
      setAutoConnectPhase('done');
      if (outcome.status === 'unreachable') void retryAutoConnectWithNotice(outcome.label, () => cancelled);
      else setAutoConnectNotice(autoConnectNoticeFor(outcome));
    })();
    return () => {
      cancelled = true;
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    if (!isNativeMobileApp || !getRuntimeApiBaseUrl()) return;
    let cancelled = false;
    const dropToConnectScreen = (notice: MobileConnectionNotice | null) => {
      logMobileConnectEvent('cold-launch:drop', { kind: notice?.kind ?? 'unknown' });
      if (notice) setAutoConnectNotice(notice);
      switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: MOBILE_DISCONNECTED_RUNTIME_KEY });
      setConnectionEpoch((value) => value + 1);
    };
    void reprobeActiveConnection().then(async (outcome) => {
      if (cancelled) return;
      if (outcome === 'switched' || outcome === 'unchanged') return;
      const label = getAutoConnectTargetLabel();
      if (outcome === 'needs-login') {
        dropToConnectScreen({ kind: 'auth-expired', label: label ?? '' });
        return;
      }
      if (outcome === 'unreachable') {
        dropToConnectScreen(null);
        void retryAutoConnectWithNotice(label, () => cancelled);
        return;
      }
      if (outcome === 'relay-limit') {
        dropToConnectScreen({ kind: 'relay-limit', label: label ?? '' });
        return;
      }
      const fallback = await autoConnectLastInstance().catch((): AutoConnectOutcome => ({ status: 'no-candidate' }));
      if (cancelled || fallback.status === 'connected') return;
      dropToConnectScreen(autoConnectNoticeFor(fallback));
    });
    return () => {
      cancelled = true;
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    setIsMobile(true);
  }, [setIsMobile]);

  React.useEffect(() => {
    if (isNativeMobileApp && !getRuntimeApiBaseUrl()) return;
    void initializeApp();
  }, [connectionEpoch, initializeApp, isNativeMobileApp]);

  const isReconnecting = !isConnected && (isNativeMobileApp ? reachedCurrentServer : connectionPhase === 'reconnecting');
  const inBackground = React.useSyncExternalStore(subscribeAppActivity, isAppInBackground);
  useInitializationRetry({
    wanted: !isConnected && !isReconnecting && !inBackground && (!isNativeMobileApp || hasRuntimeEndpoint),
    epoch: connectionEpoch,
  });

  React.useEffect(() => {
    if (!isConnected) return;
    if (providersCount === 0) void loadProviders({ source: 'mobileApp:recovery' });
    if (agentsCount === 0) void loadAgents({ source: 'mobileApp:recovery' });
  }, [agentsCount, isConnected, loadAgents, loadProviders, providersCount]);

  const lastSessionRestoreDoneRef = React.useRef(false);
  const [lastSessionRestorePending, setLastSessionRestorePending] = React.useState(isNativeMobileApp);
  React.useEffect(() => {
    if (!isNativeMobileApp || !isConnected || lastSessionRestoreDoneRef.current) return;
    let cancelled = false;
    const attempt = hasPendingSessionLink() ? null : beginLastSessionRestore({ selectNow: true, refresh: true });
    const reveal = () => {
      if (!attempt) lastSessionRestoreDoneRef.current = true;
      setLastSessionRestorePending(false);
    };
    const overlayTimeoutId = window.setTimeout(reveal, 6000);
    const showSelectedSession = () => {
      if (useSessionUIStore.getState().currentSessionId) reveal();
    };
    const stopWatchingSelection = useSessionUIStore.subscribe(showSelectedSession);
    showSelectedSession();
    void attempt?.().then((result) => {
      if (cancelled) return;
      if (result !== 'failed') lastSessionRestoreDoneRef.current = true;
      setLastSessionRestorePending(false);
    });
    return () => {
      cancelled = true;
      stopWatchingSelection();
      window.clearTimeout(overlayTimeoutId);
    };
  }, [connectionEpoch, isConnected, isNativeMobileApp]);

  React.useEffect(() => {
    if (!isConnected) return;
    opencodeClient.setDirectory(currentDirectory);
  }, [currentDirectory, isConnected]);

  React.useEffect(() => {
    if (!isConnected) return;
    void refreshSourceControlProviders(apis.sourceControl);
    void refreshSourceControlAuth(apis.sourceControl, { force: true });
    void refreshTrackers(apis.trackers);
  }, [apis.sourceControl, apis.trackers, isConnected, refreshSourceControlAuth, refreshSourceControlProviders]);


  React.useEffect(() => {
    if (!error) return;
    const timeout = window.setTimeout(() => clearError(), 5000);
    return () => window.clearTimeout(timeout);
  }, [clearError, error]);

  React.useEffect(() => {
    const waitingOnConnection = !isConnected && (isNativeMobileApp ? Boolean(getRuntimeApiBaseUrl()) : true);
    if (!waitingOnConnection) {
      setShowConnectionRecovery(false);
      return;
    }
    const timeout = window.setTimeout(() => {
      setShowConnectionRecovery(true);
    }, isNativeMobileApp ? 4000 : 8000);
    return () => window.clearTimeout(timeout);
  }, [isConnected, isNativeMobileApp, connectionEpoch, runtimeEndpointEpoch]);

  useAppFontEffects();
  usePushVisibilityBeacon({ enabled: true });
  useUpdatePolling();
  useWindowTitle();
  useRoutingSync();
  useEnterprisePolicySync();
  useSourceControlProviderSync(apis.sourceControl);
  useTrackerProviderSync(apis.trackers);
  useQuotaProviderSync();
  useGuestCatalogSync();
  useGuestMarksSync();
  useBrowserProviderSync();
  useAgentMemorySync(currentDirectory || null);
  useRouter();
  useNativePushRegistration({ enabled: isNativeMobileApp && isConnected });
  useKeepScreenAwake(isConnected);
  useNativeWidgetSync({ enabled: isNativeMobileApp && isConnected && isInitialized });
  useDeepLinkSource(!isNativeMobileApp || !isConnected ? 'offline' : isInitialized ? 'initialized' : 'connected');
  const fontsReady = useFontsReady();
  usePwaInstallPrompt(fontsReady && isInitialized && isConnected && activeSurface !== 'settings');

  if (!fontsReady) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[var(--splash-background,var(--surface-background))] text-foreground">
        {isNativeMobileApp && hasRuntimeEndpoint ? <ServerUnavailableScreen apis={apis} /> : null}
        <OpenChamberLogo width={120} height={120} isAnimated variant="splash" />
      </main>
    );
  }

  if (isNativeMobileApp && (!hasRuntimeEndpoint || (!isConnected && !isReconnecting))) {
    if (hasRuntimeEndpoint) {
      const serverListButton = (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: MOBILE_DISCONNECTED_RUNTIME_KEY });
            setConnectionEpoch((value) => value + 1);
          }}
        >
          {t('mobile.connect.cancelPassword')}
        </Button>
      );
      if (!connectionCheckFailed && !openCodeUnavailable) {
        return <MobileConnectingSplash>{showConnectionRecovery ? serverListButton : null}</MobileConnectingSplash>;
      }
      return (
        <main className="flex min-h-dvh items-center justify-center bg-[var(--splash-background,var(--surface-background))] px-6 text-center text-foreground">
          <ServerUnavailableScreen apis={apis} />
          <div className="flex max-w-sm flex-col items-center gap-4">
            <OpenChamberLogo width={120} height={120} isAnimated={false} variant="splash" />
            <div className="space-y-2">
              <h1 className="typography-h3 text-foreground">{t('sessionAuth.error.networkTitle')}</h1>
              <p className="typography-markdown text-muted-foreground">{t('mobile.connect.recovery.description')}</p>
            </div>
            {serverListButton}
          </div>
        </main>
      );
    }
    if (autoConnectPhase !== 'done') {
      return <MobileConnectingSplash />;
    }
    return <MobileDisconnectedHome onConnected={() => setConnectionEpoch((value) => value + 1)} notice={autoConnectNotice} />;
  }

  if (!isConnected && !isReconnecting) {
    if (!showConnectionRecovery || !connectionCheckFailed) {
      return (
        <main className="flex min-h-dvh items-center justify-center bg-[var(--splash-background,var(--surface-background))] text-foreground">
          <OpenChamberLogo width={120} height={120} isAnimated variant="splash" />
        </main>
      );
    }
    return (
      <main className="flex min-h-dvh items-center justify-center bg-background px-6 text-center text-foreground">
        <div className="max-w-sm space-y-3">
          <h1 className="typography-h3 text-foreground">{t('sessionAuth.error.networkTitle')}</h1>
          <p className="typography-markdown text-muted-foreground">{t('sessionAuth.error.networkDescription')}</p>
        </div>
      </main>
    );
  }

  return (
    <ErrorBoundary>
      <SyncProvider key={runtimeEndpointEpoch} sdk={opencodeClient.getSdkClient()} directory={currentDirectory || ''}>
        <RuntimeAPIProvider apis={apis}>
          <TooltipProvider skipDelayDuration={150}>
            <div className="h-full bg-background text-foreground">
              {isNativeMobileApp ? <ServerUnavailableScreen apis={apis} reprobe={handleNativeResume} /> : null}
              <AppStartupOverlay ready={!isNativeMobileApp || !lastSessionRestorePending} animated />
              <SyncAppEffects backgroundWorkEnabled={isInitialized} />
              <OpenCodeUpdateToast />
              <MobileAppUpdateToast />
              <MobileShell activeSurface={activeSurface} setActiveSurface={setActiveSurface} onActiveConnectionDeleted={() => {
                suppressAutoConnectUntilManualConnect();
                switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: MOBILE_DISCONNECTED_RUNTIME_KEY });
                setConnectionEpoch((value) => value + 1);
              }} />
              <AppLinkConfirmDialog />
              <SnippetQuickCreateDialog />
              <GlobalQuestionDialogs />
              <OpenCodeTrustDialog />
              {isolatedSpacesEnabled ? <><SpaceAccessDialog /><SpaceActionsSheet /><SpaceApplyDialog /><SpaceDeleteDialog /><SpaceSetupOutputDialog /></> : null}
              <MobileToaster />
              <MobileAccountSheets />
              {isInitialized ? <ConfigUpdateOverlay /> : null}
            </div>
          </TooltipProvider>
        </RuntimeAPIProvider>
      </SyncProvider>
    </ErrorBoundary>
  );
}

export function MobileApp(props: MobileAppProps) {
  useMobileRuntimeReset();
  const endpoint = React.useSyncExternalStore(
    (notify) => subscribeRuntimeEndpointChanged(() => notify()),
    getRuntimeApiBaseUrl,
    getRuntimeApiBaseUrl,
  );
  const hasRuntimeEndpoint = Boolean(endpoint);
  return (
    <OpenCodeCompatibilityGate enabled={!isCapacitorMobileApp() || hasRuntimeEndpoint}>
      <MobileAppContent {...props} hasRuntimeEndpoint={hasRuntimeEndpoint} />
    </OpenCodeCompatibilityGate>
  );
}

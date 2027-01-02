import React from 'react';

import type { MobileChangesInitialDiff } from '@/hooks/useMobileChangesNavigation';
import { closeAllBackLayers } from '@/lib/mobileBackLayers';
import type { MobileUncover, MobileWorkspaceTab } from '@/lib/mobileWorkspaceTabs';
import { useUIStore } from '@/stores/useUIStore';

import { clearSidebarFocus, focusSidebarSection } from '@/components/session/sidebar/sections/sectionActions';

import { useDeepLinkHandlers } from './deepLinkNavigation';
import type { SessionsFilter } from './deepLinks';

type SettingsPage = Parameters<ReturnType<typeof useUIStore.getState>['setSettingsPage']>[0];

type MobileShell = {
  isTabletLayout: boolean;
  workspaceAsPanel: boolean;
  setSidebarOpen: (open: boolean) => void;
  setSessionsSheetOpen: (open: boolean) => void;
  setWorkspaceTab: (tab: MobileWorkspaceTab) => void;
  setWorkspaceOpen: (open: boolean) => void;
  setOpenReceivedPage: (page: null) => void;
  openSurface: (surface: 'instances' | 'update') => void;
  openFilesSurface: () => void;
  openChangesSurface: (diff: MobileChangesInitialDiff | null) => void;
  openSettingsSurface: (stage: 'nav' | 'page-content') => void;
  closeSurface: () => void;
  closeGuestPage: () => void;
  closeWorkspace: () => void;
};

export function useMobileDeepLinkHandlers({
  isTabletLayout, workspaceAsPanel, setSidebarOpen, setSessionsSheetOpen, setWorkspaceTab, setWorkspaceOpen, setOpenReceivedPage,
  openSurface, openFilesSurface, openChangesSurface, openSettingsSurface, closeSurface, closeGuestPage, closeWorkspace,
}: MobileShell): () => void {
  const uncover = React.useCallback<MobileUncover>((target) => {
    closeAllBackLayers();
    setOpenReceivedPage(null);
    closeSurface();
    if (target === 'page' || (target === 'chat' && !workspaceAsPanel)) closeWorkspace();
    if (target === 'chat') closeGuestPage();
    setSessionsSheetOpen(false);
    useUIStore.getState().setRunOverviewKey(null);
  }, [closeGuestPage, closeSurface, closeWorkspace, setOpenReceivedPage, setSessionsSheetOpen, workspaceAsPanel]);
  const handlers = React.useMemo(
    () => ({
      uncover,
      showChat: () => {
        uncover('page');
        closeGuestPage();
      },
      openSessions: (filter?: SessionsFilter) => {
        if (filter === 'attention') {
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
          focusSidebarSection(filter);
          closeAllBackLayers();
          setOpenReceivedPage(null);
          closeSurface();
          closeGuestPage();
          if (!workspaceAsPanel) closeWorkspace();
        } else clearSidebarFocus();
        if (isTabletLayout) setSidebarOpen(true);
        else setSessionsSheetOpen(true);
      },
      openView: (target: 'files' | 'mcp' | 'instances' | 'update') => {
        closeAllBackLayers();
        if (target === 'files') {
          openFilesSurface();
          return;
        }
        if (target === 'mcp') {
          setWorkspaceTab('status');
          setWorkspaceOpen(true);
          return;
        }
        openSurface(target);
      },
      openChanges: ({ path, staged }: { path?: string; staged?: boolean } = {}) => {
        closeAllBackLayers();
        openChangesSurface(path ? { path, staged: staged === true } : null);
      },
      openSettings: (section?: string) => {
        closeAllBackLayers();
        if (section) useUIStore.getState().setSettingsPage(section as SettingsPage);
        openSettingsSurface(section ? 'page-content' : 'nav');
      },
      openPages: () => {
        closeAllBackLayers();
        setOpenReceivedPage(null);
        closeSurface();
        closeGuestPage();
        setWorkspaceTab('pages');
        setWorkspaceOpen(true);
      },
    }),
    [
      closeGuestPage, closeSurface, closeWorkspace, isTabletLayout, openChangesSurface, openFilesSurface, openSettingsSurface,
      openSurface, setOpenReceivedPage, setSessionsSheetOpen, setSidebarOpen, setWorkspaceOpen, setWorkspaceTab, uncover, workspaceAsPanel,
    ],
  );
  useDeepLinkHandlers(handlers);
  return handlers.showChat;
}

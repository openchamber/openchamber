import { clearGuestPageDirtyForGuest, guardGuestPageLeave } from '@/lib/guests/page-dirty';
import { isMobileSurfaceRuntime } from '@/lib/runtimeSurface';
import type { UIStore, UIStoreSlice } from './types';

export const isChatCoveredByPage = (state: UIStore): boolean => state.runOverviewKey !== null || (!isMobileSurfaceRuntime() && (
  state.isScheduledTasksDialogOpen
  || state.isArchivePageOpen
  || state.isIntegrationsCatalogOpen
  || state.isUsageStatsPageOpen
  || state.isSourceBoardOpen
  || state.isOverviewOpen
  || state.worktreesPageProjectId !== null
  || (state.isolatedSpacesEnabled && state.spacesPageProjectId !== null)
  || state.openGuestPageId !== null
));

export const createNavigationActions: UIStoreSlice<
  | 'toggleExpandedInput'
  | 'setExpandedInput'
  | 'setSessionSwitcherOpen'
  | 'setSessionDropdownOpen'
  | 'setPendingDiffFile'
  | 'setPendingCommentLocation'
  | 'setPendingTurnDiffFile'
  | 'setPendingFileNavigation'
  | 'setPendingFileFocusPath'
  | 'setPendingDirectoryReveal'
  | 'navigateToDiff'
  | 'consumePendingDiffFile'
  | 'setIsMobile'
  | 'toggleCommandPalette'
  | 'setCommandPaletteOpen'
  | 'setFileContentSearchOpen'
  | 'toggleHelpDialog'
  | 'setHelpDialogOpen'
  | 'setProjectActionsDialogOpen'
  | 'setAboutDialogOpen'
  | 'setOpenCodeStatusDialogOpen'
  | 'setOpenCodeStatusText'
  | 'setSessionCreateDialogOpen'
  | 'setScheduledTasksDialogOpen'
  | 'setArchivePageOpen'
  | 'setIntegrationsCatalogOpen'
  | 'setUsageStatsPageOpen'
  | 'setSourceBoardOpen'
  | 'setOverviewOpen'
  | 'setWorktreesPageProjectId'
  | 'setSpacesPageProjectId'
  | 'setOpenGuestPage'
  | 'forceCloseGuestPage'
  | 'closeMainSurfaces'
  | 'setSettingsDialogOpen'
  | 'setNewWorktreeDialogOpen'
  | 'setModelSelectorOpen'
  | 'setSidebarSection'
  | 'setSettingsPage'
  | 'setSettingsProvidersClassificationRequested'
  | 'setSettingsProvidersOpenRequested'
  | 'requestSettingsJump'
  | 'openSettingsAt'
  | 'clearSettingsJumpRequest'
  | 'setSettingsProvidersConnectRequested'
  | 'setSettingsProjectPath'
  | 'setSettingsProjectsSelectedId'
  | 'setSettingsRemoteInstancesSelectedId'
  | 'setEventStreamStatus'
  | 'setRunOverviewKey'
  | 'requestParallelComposer'
  | 'consumeParallelComposerRequest'
  | 'setTimelineDialogOpen'
  | 'setPromptNavigatorPanelOpen'
  | 'togglePromptNavigatorPanel'
  | 'setImagePreviewOpen'
  | 'viewPagerPage'
  | 'setViewPagerPage'
> = (set, get) => ({
  toggleExpandedInput: () => {
    set((state) => ({ isExpandedInput: !state.isExpandedInput }));
  },

  setExpandedInput: (value) => {
    if (get().isExpandedInput === value) return;
    set({ isExpandedInput: value });
  },
  setSessionSwitcherOpen: (open) => {
    if (get().isSessionSwitcherOpen === open) {
      return;
    }
    set({ isSessionSwitcherOpen: open });
  },

  setSessionDropdownOpen: (open) => {
    if (get().isSessionDropdownOpen === open) {
      return;
    }
    set({ isSessionDropdownOpen: open });
  },

  setPendingDiffFile: (filePath, staged = false, scope = null) => {
    set({
      pendingDiffFile: filePath,
      pendingDiffStaged: filePath ? staged : false,
      pendingDiffScope: filePath ? scope : null,
    });
  },

  setPendingCommentLocation: (location) => {
    set({ pendingCommentLocation: location });
  },

  setPendingTurnDiffFile: (request) => {
    set({ pendingTurnDiffFile: request });
  },

  setPendingFileNavigation: (navigation) => {
    set({ pendingFileNavigation: navigation });
  },

  setPendingFileFocusPath: (path) => {
    set({ pendingFileFocusPath: path });
  },

  setPendingDirectoryReveal: (request) => {
    set({ pendingDirectoryReveal: request });
  },

  navigateToDiff: (filePath, staged = false, scope = null) => {
    set({ pendingDiffFile: filePath, pendingDiffStaged: staged, pendingDiffScope: scope });
  },

  consumePendingDiffFile: () => {
    const { pendingDiffFile } = get();
    if (pendingDiffFile) {
      set({ pendingDiffFile: null, pendingDiffStaged: false, pendingDiffScope: null });
    }
    return pendingDiffFile;
  },

  setIsMobile: (isMobile) => {
    set({ isMobile });
  },

  toggleCommandPalette: () => {
    set((state) => ({ isCommandPaletteOpen: !state.isCommandPaletteOpen }));
  },

  setCommandPaletteOpen: (open) => {
    set({ isCommandPaletteOpen: open });
  },

  setFileContentSearchOpen: (open) => {
    set({ isFileContentSearchOpen: open });
  },

  toggleHelpDialog: () => {
    set((state) => ({ isHelpDialogOpen: !state.isHelpDialogOpen }));
  },

  setHelpDialogOpen: (open) => {
    set({ isHelpDialogOpen: open });
  },

  setProjectActionsDialogOpen: (open) => {
    set({ isProjectActionsDialogOpen: open });
  },

  setAboutDialogOpen: (open) => {
    set({ isAboutDialogOpen: open });
  },

  setOpenCodeStatusDialogOpen: (open) => {
    set({ isOpenCodeStatusDialogOpen: open });
  },

  setOpenCodeStatusText: (text) => {
    set({ openCodeStatusText: text });
  },

  setSessionCreateDialogOpen: (open) => {
    set({ isSessionCreateDialogOpen: open });
  },

  setScheduledTasksDialogOpen: (open) => {
    if (!open) {
      set({ isScheduledTasksDialogOpen: false });
      return;
    }
    guardGuestPageLeave(() => {
      set({ isScheduledTasksDialogOpen: true, isArchivePageOpen: false, isIntegrationsCatalogOpen: false, isUsageStatsPageOpen: false, isSourceBoardOpen: false, isOverviewOpen: false, worktreesPageProjectId: null, spacesPageProjectId: null, runOverviewKey: null, openGuestPageId: null });
    });
  },

  setArchivePageOpen: (open) => {
    if (!open) {
      set({ isArchivePageOpen: false });
      return;
    }
    guardGuestPageLeave(() => {
      set({ isArchivePageOpen: true, archivePageOpenCount: get().archivePageOpenCount + 1, isUsageStatsPageOpen: false, isIntegrationsCatalogOpen: false, isSourceBoardOpen: false, isOverviewOpen: false, isScheduledTasksDialogOpen: false, worktreesPageProjectId: null, spacesPageProjectId: null, runOverviewKey: null, openGuestPageId: null });
    });
  },

  setIntegrationsCatalogOpen: (open) => {
    if (!open) {
      set({ isIntegrationsCatalogOpen: false });
      return;
    }
    guardGuestPageLeave(() => {
      set({ isIntegrationsCatalogOpen: true, isArchivePageOpen: false, isUsageStatsPageOpen: false, isSourceBoardOpen: false, isOverviewOpen: false, isScheduledTasksDialogOpen: false, worktreesPageProjectId: null, spacesPageProjectId: null, runOverviewKey: null, openGuestPageId: null });
    });
  },

  setUsageStatsPageOpen: (open) => {
    if (!open) {
      set({ isUsageStatsPageOpen: false });
      return;
    }
    guardGuestPageLeave(() => {
      set({ isUsageStatsPageOpen: true, isSourceBoardOpen: false, isOverviewOpen: false, isArchivePageOpen: false, isIntegrationsCatalogOpen: false, isScheduledTasksDialogOpen: false, worktreesPageProjectId: null, spacesPageProjectId: null, runOverviewKey: null, openGuestPageId: null });
    });
  },

  setSourceBoardOpen: (open) => {
    if (!open) {
      set({ isSourceBoardOpen: false });
      return;
    }
    guardGuestPageLeave(() => {
      set({ isSourceBoardOpen: true, isOverviewOpen: false, isUsageStatsPageOpen: false, isArchivePageOpen: false, isIntegrationsCatalogOpen: false, isScheduledTasksDialogOpen: false, worktreesPageProjectId: null, spacesPageProjectId: null, runOverviewKey: null, openGuestPageId: null });
    });
  },

  setOverviewOpen: (open) => {
    if (open && !get().overviewFeatureAvailable) return;
    if (!open) {
      set({ isOverviewOpen: false });
      return;
    }
    guardGuestPageLeave(() => {
      set({ isOverviewOpen: true, isSourceBoardOpen: false, isUsageStatsPageOpen: false, isArchivePageOpen: false, isIntegrationsCatalogOpen: false, isScheduledTasksDialogOpen: false, worktreesPageProjectId: null, spacesPageProjectId: null, runOverviewKey: null, openGuestPageId: null });
    });
  },

  setWorktreesPageProjectId: (projectId) => {
    if (!projectId) {
      set({ worktreesPageProjectId: null });
      return;
    }
    guardGuestPageLeave(() => {
      set({ worktreesPageProjectId: projectId, spacesPageProjectId: null, isScheduledTasksDialogOpen: false, isArchivePageOpen: false, isIntegrationsCatalogOpen: false, isUsageStatsPageOpen: false, isSourceBoardOpen: false, isOverviewOpen: false, runOverviewKey: null, openGuestPageId: null });
    });
  },

  setSpacesPageProjectId: (projectId) => {
    if (!projectId) {
      set({ spacesPageProjectId: null });
      return;
    }
    guardGuestPageLeave(() => {
      set({ spacesPageProjectId: projectId, worktreesPageProjectId: null, isScheduledTasksDialogOpen: false, isArchivePageOpen: false, isIntegrationsCatalogOpen: false, isUsageStatsPageOpen: false, isSourceBoardOpen: false, isOverviewOpen: false, runOverviewKey: null, openGuestPageId: null });
    });
  },

  setOpenGuestPage: (id) => {
    const current = get().openGuestPageId;
    if (current === id) return;
    const apply = () => {
      set(id ? { openGuestPageId: id, isScheduledTasksDialogOpen: false, isArchivePageOpen: false, isIntegrationsCatalogOpen: false, isUsageStatsPageOpen: false, isSourceBoardOpen: false, isOverviewOpen: false, worktreesPageProjectId: null, spacesPageProjectId: null, runOverviewKey: null }
        : { openGuestPageId: null });
    };
    if (current !== null) {
      guardGuestPageLeave(apply);
      return;
    }
    apply();
  },

  forceCloseGuestPage: (expectedId) => {
    const current = get().openGuestPageId;
    if (!current) return;
    if (expectedId !== undefined && current !== expectedId) return;
    clearGuestPageDirtyForGuest(current);
    set({ openGuestPageId: null });
  },

  closeMainSurfaces: () => {
    const state = get();
    if (!state.isScheduledTasksDialogOpen && !state.isArchivePageOpen && !state.isIntegrationsCatalogOpen && !state.isUsageStatsPageOpen && !state.isSourceBoardOpen && !state.isOverviewOpen && !state.worktreesPageProjectId && !state.spacesPageProjectId && !state.runOverviewKey && !state.openGuestPageId) {
      return;
    }
    const apply = () => {
      set({
        isScheduledTasksDialogOpen: false,
        isArchivePageOpen: false,
        isIntegrationsCatalogOpen: false,
        isUsageStatsPageOpen: false,
        isSourceBoardOpen: false,
        isOverviewOpen: false,
        worktreesPageProjectId: null,
        spacesPageProjectId: null,
        runOverviewKey: null,
        openGuestPageId: null,
      });
    };
    if (state.openGuestPageId !== null) {
      guardGuestPageLeave(apply);
      return;
    }
    apply();
  },

  setSettingsDialogOpen: (open) => {
    set((state) => {
      if (!open) {
        return { isSettingsDialogOpen: false };
      }
      if (state.settingsHasOpenedOnce) {
        return { isSettingsDialogOpen: true };
      }
      return { isSettingsDialogOpen: true, settingsHasOpenedOnce: true };
    });
  },

  setNewWorktreeDialogOpen: (open, project = null) => {
    set(open ? { isNewWorktreeDialogOpen: true, newWorktreeDialogProject: project } : { isNewWorktreeDialogOpen: false });
  },

  setModelSelectorOpen: (open) => {
    set({ isModelSelectorOpen: open });
  },

  setSidebarSection: (section) => {
    set({ sidebarSection: section });
  },

  setSettingsPage: (slug) => {
    set({ settingsPage: slug });
  },

  setSettingsProvidersClassificationRequested: (requested) => {
    set({ settingsProvidersClassificationRequested: requested });
  },

  setSettingsProvidersOpenRequested: (providerId) => {
    set({ settingsProvidersOpenRequested: providerId });
  },

  requestSettingsJump: (page, itemId = null) => {
    set({ settingsJumpRequest: { page, itemId } });
  },

  openSettingsAt: (page, itemId = null) => {
    get().requestSettingsJump(page, itemId);
    get().setSettingsDialogOpen(true);
  },

  clearSettingsJumpRequest: () => {
    set({ settingsJumpRequest: null });
  },

  setSettingsProvidersConnectRequested: (requested) => {
    set({ settingsProvidersConnectRequested: requested });
  },

  setSettingsProjectPath: (path) => {
    const trimmed = path?.trim();
    set({ settingsProjectPath: trimmed ? trimmed : null });
  },

  setSettingsProjectsSelectedId: (projectId) => {
    set({ settingsProjectsSelectedId: projectId });
  },

  setSettingsRemoteInstancesSelectedId: (instanceId) => {
    set({ settingsRemoteInstancesSelectedId: instanceId });
  },

  setEventStreamStatus: (status, hint) => {
    set({
      eventStreamStatus: status,
      eventStreamHint: hint ?? null,
    });
  },

  setRunOverviewKey: (runKey) => {
    if (!runKey) {
      set({ runOverviewKey: null });
      return;
    }
    guardGuestPageLeave(() => {
      set({ runOverviewKey: runKey, isSessionSwitcherOpen: false, isScheduledTasksDialogOpen: false, isArchivePageOpen: false, isIntegrationsCatalogOpen: false, isUsageStatsPageOpen: false, isSourceBoardOpen: false, isOverviewOpen: false, worktreesPageProjectId: null, spacesPageProjectId: null, openGuestPageId: null });
    });
  },

  requestParallelComposer: (prompt = '', options) => {
    set((state) => ({
      parallelComposerRequest: { id: (state.parallelComposerRequest?.id ?? 0) + 1, prompt, isolate: options?.isolate === true, plan: options?.plan ?? null },
      isSessionSwitcherOpen: false,
    }));
  },

  consumeParallelComposerRequest: (id) => {
    if (get().parallelComposerRequest?.id !== id) return;
    set({ parallelComposerRequest: null });
  },

  setTimelineDialogOpen: (open) => {
    set({ isTimelineDialogOpen: open });
  },

  setPromptNavigatorPanelOpen: (open) => {
    set({ isPromptNavigatorPanelOpen: open });
  },

  togglePromptNavigatorPanel: () => {
    set((state) => ({ isPromptNavigatorPanelOpen: !state.isPromptNavigatorPanelOpen }));
  },

  setImagePreviewOpen: (open) => {
    set({ isImagePreviewOpen: open });
  },

  viewPagerPage: 'center',

  setViewPagerPage: (page: 'left' | 'center' | 'right') => {
    set({ viewPagerPage: page });
    set({ isSessionSwitcherOpen: page === 'left' });
  },
});

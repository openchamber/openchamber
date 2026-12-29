import { isPluginContextPanelMode, type ContextPanelMode } from '@/lib/surfaces/modes';
import { shownMobileWorkspaceTabs, storedMobileWorkspaceTabOrder } from '@/lib/mobileWorkspaceTabs';
import { carrySurfaceToZone, CONTEXT_ZONES, getZoneView, railDockOf, resolveZoneActiveTab, resolveZoneActiveTabId, withRailDock, withZoneView, zoneOfMode } from '@/lib/workspace/zones';
import { carryShownSurfaces } from '@/lib/contextWindow/layoutState';
import { sidebarPanelGuest } from '@/lib/guests/surfaces';
import { isVSCodeRuntime } from '@/lib/desktop';
import { isMobileSurfaceRuntime } from '@/lib/runtimeSurface';
import { projectSidebarExtension } from './sidebarExtension';
import { isContextWindow } from '@/lib/contextWindow/role';
import { useContextWindowStore } from '@/lib/contextWindow/store';
import type { ContextZone, ContextZonePlacement } from '@/lib/workspace/zones';
import { sanitizeWorkStatusSectionOrder } from '@/components/chat/work-status/sections';
import { clampContextEditorTreeWidth, clampGitSidebarWidth, clampWorkflowsSidebarWidth } from './preferences';
import type { ContextPanelDirectoryState, UIStore, UIStoreSlice } from './types';
import { normalizeDirectoryPath, clampContextZoneSize } from './contextTabs';
import {
  touchContextPanelState,
  clampContextPanelRoots,
  closeContextPanelTabs,
  pushContextZoneReturnEntry,
  clearContextZoneReturnStack,
  pruneContextZoneReturnStacks,
  setContextZoneReturnStack,
  resolveContextZoneReturnTarget,
} from './contextPanelState';
import {
  canShareContextPanel,
  restoreRememberedPanels,
  sharedPanelClosed,
  sharedPanelInZone,
  sharedPanelMoved,
  sharedPanelsAfterRailMove,
  sharedPanelShown,
  startSharingPanels,
} from './sharedPanels';

const moveContextSurfacePatch = (state: UIStore, mode: ContextPanelMode, zone: ContextZone): Partial<UIStore> => {
  const from = zoneOfMode(state.contextSurfaceZones, mode);
  if (from === zone) {
    return {};
  }

  const placement: ContextZonePlacement = { ...state.contextSurfaceZones };
  if (zone === railDockOf(placement)) {
    delete placement[mode];
  } else {
    placement[mode] = zone;
  }

  const byDirectory: Record<string, ContextPanelDirectoryState> = {};
  let contextZoneReturnStack = state.contextZoneReturnStack;
  for (const [directory, panel] of Object.entries(state.contextPanelByDirectory)) {
    const prevDest = getZoneView(panel, zone);
    const nextPanel = carrySurfaceToZone(panel, mode, from, zone, placement);
    const nextDest = getZoneView(nextPanel, zone);
    byDirectory[directory] = nextPanel;
    if (!getZoneView(nextPanel, from).isOpen) {
      contextZoneReturnStack = clearContextZoneReturnStack(contextZoneReturnStack, directory, from);
    }
    if (nextDest.isOpen && (nextDest.activeTabId !== prevDest.activeTabId || !prevDest.isOpen)) {
      contextZoneReturnStack = clearContextZoneReturnStack(contextZoneReturnStack, directory, zone);
    }
    const fromStack = contextZoneReturnStack[directory]?.[from];
    if (fromStack && fromStack.some((entry) => entry.mode === mode)) {
      contextZoneReturnStack = setContextZoneReturnStack(
        contextZoneReturnStack,
        directory,
        from,
        fromStack.filter((entry) => entry.mode !== mode),
      );
    }
  }

  return {
    contextSurfaceZones: placement,
    contextPanelByDirectory: byDirectory,
    ...sharedPanelMoved(state, mode, placement),
    contextZoneReturnStack,
    expandedContextZone: state.expandedContextZone === from ? null : state.expandedContextZone,
  };
};

export const createWorkspaceActions: UIStoreSlice<
  | 'toggleSidebar'
  | 'setSidebarOpen'
  | 'setSidebarFoldedForExpandedZone'
  | 'setSidebarFoldedForSide'
  | 'setSidebarWidth'
  | 'setContextRailOrder'
  | 'toggleContextEditorTree'
  | 'toggleContextEditor'
  | 'setContextEditorTreeWidth'
  | 'setGitSidebarWidth'
  | 'setWorkflowsSidebarWidth'
  | 'closeContextPanel'
  | 'toggleContextPanel'
  | 'closeContextZone'
  | 'toggleContextPanelExpanded'
  | 'setContextZoneSize'
  | 'setContextZoneExpandedChatSize'
  | 'moveContextSurfaceToZone'
  | 'moveExtensionPanel'
  | 'setContextRailDock'
  | 'setPanelsRememberedPerFolder'
  | 'showSharedContextPanels'
  | 'setWorkStatusSectionExpanded'
  | 'setMessageQueueExpanded'
  | 'setWorkStatusScrollTop'
  | 'setWorkStatusPanelEnabled'
  | 'setWorkStatusPanelVisible'
  | 'setWorkStatusPanelFits'
  | 'setWorkStatusOverlayOpen'
  | 'setWorkStatusSectionVisible'
  | 'setWorkStatusHiddenSections'
  | 'setMobileWorkStatusSectionVisible'
  | 'setMobileWorkStatusHiddenSections'
  | 'setWorkStatusSectionOrder'
  | 'setContextRailSurfaceVisible'
  | 'setContextRailHiddenSurfaces'
  | 'setMobileWorkspaceTabOrder'
  | 'setMobileWorkspaceTabVisible'
> = (set, get) => ({
  toggleSidebar: () => {
    set((state) => ({ isSidebarOpen: !state.isSidebarOpen }));
  },

  setSidebarOpen: (open) => {
    set((state) => state.isSidebarOpen === open ? state : { isSidebarOpen: open });
  },

  setSidebarFoldedForExpandedZone: (folded) => {
    set((state) => state.sidebarFoldedForExpandedZone === folded ? state : { sidebarFoldedForExpandedZone: folded });
  },

  setSidebarFoldedForSide: (side) => {
    set((state) => state.sidebarFoldedForSide === side ? state : { sidebarFoldedForSide: side });
  },

  setSidebarWidth: (width) => {
    set({ sidebarWidth: width });
  },

  setContextRailOrder: (order) => {
    const sanitized = Array.isArray(order)
      ? order.filter((id, index) => typeof id === 'string' && id.trim() !== '' && order.indexOf(id) === index)
      : [];
    set({ contextRailOrder: sanitized });
  },

  toggleContextEditorTree: () => {
    set((state) => (state.contextEditorTreeVisible && !state.contextEditorVisible
      ? { contextEditorTreeVisible: false, contextEditorVisible: true }
      : { contextEditorTreeVisible: !state.contextEditorTreeVisible }));
  },

  toggleContextEditor: () => {
    set((state) => (state.contextEditorVisible && !state.contextEditorTreeVisible
      ? { contextEditorVisible: false, contextEditorTreeVisible: true }
      : { contextEditorVisible: !state.contextEditorVisible }));
  },

  setContextEditorTreeWidth: (width) => {
    if (!Number.isFinite(width)) {
      return;
    }
    set({ contextEditorTreeWidth: clampContextEditorTreeWidth(width) });
  },

  setGitSidebarWidth: (width) => {
    if (!Number.isFinite(width)) {
      return;
    }
    set({ gitSidebarWidth: clampGitSidebarWidth(width) });
  },

  setWorkflowsSidebarWidth: (width) => {
    if (!Number.isFinite(width)) {
      return;
    }
    set({ workflowsSidebarWidth: clampWorkflowsSidebarWidth(width) });
  },

  closeContextPanel: (directory) => {
    get().closeContextZone(directory, 'right');
  },

  toggleContextPanel: (directory) => {
    const state = get();
    const panel = state.contextPanelByDirectory[directory];
    const zone = railDockOf(state.contextSurfaceZones);
    const view = panel ? getZoneView(panel, zone) : null;
    const tabId = panel && view
      ? resolveZoneActiveTabId(panel.tabs, state.contextSurfaceZones, zone, view.activeTabId)
      : null;
    if (view?.isOpen) state.closeContextZone(directory, zone);
    else if (tabId) state.setActiveContextPanelTab(directory, tabId);
    else state.openContextSurface(directory, 'git');
  },

  closeContextZone: (directory, zone, options) => {
    const normalizedDirectory = normalizeDirectoryPath((directory || '').trim());
    if (!normalizedDirectory) {
      return;
    }

    set((state) => {
      const prev = state.contextPanelByDirectory[normalizedDirectory];
      if (!prev || !getZoneView(prev, zone).isOpen) {
        return state;
      }

      const current = touchContextPanelState(prev, state.contextSurfaceZones);
      const closedMode = options?.onlyHere ? undefined : resolveZoneActiveTab(current, state.contextSurfaceZones, zone)?.mode;
      const closed = closedMode ? sharedPanelClosed(state, closedMode) : {};
      if (options?.returnToPrevious) {
        const target = resolveContextZoneReturnTarget(
          current,
          state.contextSurfaceZones,
          zone,
          state.contextZoneReturnStack[normalizedDirectory]?.[zone],
          options.eligibleTabIds,
        );
        if (target) {
          const now = Date.now();
          const showsFile = target.tab.mode === 'file' && Boolean(target.tab.targetPath);
          const next = withZoneView({
            ...current,
            touchedAt: now,
            tabs: current.tabs.map((tab) => (tab.id === target.tab.id ? { ...tab, touchedAt: now } : tab)),
          }, zone, { isOpen: true, activeTabId: target.tab.id });
          const byDirectory = {
            ...state.contextPanelByDirectory,
            [normalizedDirectory]: next,
          };
          const clamped = clampContextPanelRoots(byDirectory, 20);
          return {
            contextPanelByDirectory: clamped,
            contextZoneReturnStack: pruneContextZoneReturnStacks(
              setContextZoneReturnStack(
                state.contextZoneReturnStack,
                normalizedDirectory,
                zone,
                target.remainingStack,
              ),
              clamped,
            ),
            ...closed,
            ...sharedPanelShown({ ...state, ...closed }, target.tab.mode),
            contextEditorVisible: showsFile || state.contextEditorVisible,
          };
        }
      }

      const byDirectory = {
        ...state.contextPanelByDirectory,
        [normalizedDirectory]: withZoneView(current, zone, { isOpen: false }),
      };

      const clamped = clampContextPanelRoots(byDirectory, 20);
      return {
        ...closed,
        contextPanelByDirectory: clamped,
        contextZoneReturnStack: pruneContextZoneReturnStacks(
          clearContextZoneReturnStack(state.contextZoneReturnStack, normalizedDirectory, zone),
          clamped,
        ),
      };
    });
  },

  toggleContextPanelExpanded: (directory, zone = 'right') => {
    const normalizedDirectory = normalizeDirectoryPath((directory || '').trim());
    if (!normalizedDirectory) {
      return;
    }

    set((state) => ({ expandedContextZone: state.expandedContextZone === zone ? null : zone }));
  },

  setContextZoneSize: (zone, size) => {
    set((state) => ({ contextZoneSizes: { ...state.contextZoneSizes, [zone]: clampContextZoneSize(zone, size) } }));
  },

  setContextZoneExpandedChatSize: (zone, size) => {
    if (!Number.isFinite(size)) return;
    set((state) => ({ contextZoneExpandedChatSizes: { ...state.contextZoneExpandedChatSizes, [zone]: Math.max(0, Math.round(size)) } }));
  },

  moveContextSurfaceToZone: (mode, zone) => {
    if (zoneOfMode(get().contextSurfaceZones, mode) === zone) return;
    set((state) => moveContextSurfacePatch(state, mode, zone));
  },

  moveExtensionPanel: ({ directory, tabId, to }) => {
    const { detached, detaching } = useContextWindowStore.getState();
    if (detached || detaching || isContextWindow() || isVSCodeRuntime() || get().isMobile || isMobileSurfaceRuntime()) return false;
    const key = normalizeDirectoryPath(directory);
    if (!key) return false;
    const state = get();
    const previous = state.sidebarExtension;
    if (to !== 'sidebar') {
      if (previous?.directory !== key || previous.tab.id !== tabId) return false;
      const moved = { ...state, ...moveContextSurfacePatch(state, previous.tab.mode, to) };
      const panel = touchContextPanelState(moved.contextPanelByDirectory[key], moved.contextSurfaceZones);
      const active = getZoneView(panel, to).isOpen ? resolveZoneActiveTab(panel, moved.contextSurfaceZones, to) : null;
      const byDirectory = projectSidebarExtension(moved, { reveal: true });
      set({
        contextSurfaceZones: moved.contextSurfaceZones,
        contextPanelByDirectory: byDirectory,
        contextZoneReturnStack: pruneContextZoneReturnStacks(
          pushContextZoneReturnEntry(moved.contextZoneReturnStack, key, to, active, previous.tab.mode),
          byDirectory,
        ),
        expandedContextZone: moved.expandedContextZone,
        sharedContextPanels: moved.sharedContextPanels,
        ...sharedPanelShown(moved, previous.tab.mode),
        sidebarExtension: null,
      });
      return true;
    }
    const panel = state.contextPanelByDirectory[key];
    if (!panel) return false;
    const tab = panel.tabs.find((candidate) => candidate.id === tabId);
    if (!tab || !isPluginContextPanelMode(tab.mode)) return false;
    const guest = sidebarPanelGuest(tab.mode, tab.targetDirectory);
    if (!guest) return false;

    const placement = state.contextSurfaceZones;
    const from = zoneOfMode(placement, tab.mode);
    const wasShown = getZoneView(panel, from).isOpen && resolveZoneActiveTab(panel, placement, from)?.id === tab.id;
    const closed = closeContextPanelTabs(panel, [tab.id], placement);
    const fallback = wasShown ? resolveZoneActiveTab(closed, placement, from) : null;
    const source = fallback ? withZoneView(closed, from, { isOpen: true, activeTabId: fallback.id }) : closed;
    const withoutTab = { ...state.contextPanelByDirectory, [key]: source };
    const byDirectory = projectSidebarExtension({ ...state, contextPanelByDirectory: withoutTab }, { reveal: false });
    const sourceClosed = !getZoneView(byDirectory[key], from).isOpen;
    const sourceFallbackTabId = wasShown ? fallback?.id ?? null : undefined;
    const stack = sourceClosed
      ? clearContextZoneReturnStack(state.contextZoneReturnStack, key, from)
      : state.contextZoneReturnStack;
    set({
      contextPanelByDirectory: byDirectory,
      contextZoneReturnStack: pruneContextZoneReturnStacks(stack, byDirectory),
      expandedContextZone: sourceClosed && state.expandedContextZone === from ? null : state.expandedContextZone,
      sidebarExtension: { directory: key, tab: { ...tab, mode: tab.mode }, sourceFallbackTabId, label: guest.name },
      isSidebarOpen: true,
    });
    return true;
  },

  setContextRailDock: (dock) => {
    if (railDockOf(get().contextSurfaceZones) === dock) {
      return;
    }
    set((state) => {
      if (railDockOf(state.contextSurfaceZones) === dock) {
        return state;
      }
      const placement = withRailDock(state.contextSurfaceZones, dock);
      return {
        contextSurfaceZones: placement,
        contextPanelByDirectory: carryShownSurfaces(state.contextPanelByDirectory, state.contextSurfaceZones, placement),
        ...sharedPanelsAfterRailMove(state, placement),
        expandedContextZone: null,
        contextZoneReturnStack: {},
      };
    });
  },

  setPanelsRememberedPerFolder: (directory, remembered) => {
    set((state) => {
      const shared = state.sharedContextPanels;
      if (remembered === (shared === null)) return state;
      if (shared) {
        return {
          sharedContextPanels: null,
          sharedPanelsFollowedChat: false,
          contextPanelByDirectory: restoreRememberedPanels(state, shared),
          contextZoneReturnStack: {},
        };
      }
      return {
        sharedContextPanels: startSharingPanels(
          projectSidebarExtension(state, { forSharing: true }),
          state.contextSurfaceZones,
          normalizeDirectoryPath((directory || '').trim()),
        ),
      };
    });
  },

  showSharedContextPanels: (directory, available, arrived) => {
    const normalizedDirectory = normalizeDirectoryPath((directory || '').trim());
    if (!normalizedDirectory) return;
    for (const zone of CONTEXT_ZONES) {
      const state = get();
      if (!state.sharedContextPanels) return;
      const placement = state.contextSurfaceZones;
      const wanted = sharedPanelInZone(state.sharedContextPanels, placement, zone);
      if (arrived && !(wanted && arrived.includes(wanted))) continue;
      if (state.sidebarExtension?.directory === normalizedDirectory && state.sidebarExtension.tab.mode === wanted) continue;
      const panel = state.contextPanelByDirectory[normalizedDirectory];
      const tab = panel && getZoneView(panel, zone).isOpen ? resolveZoneActiveTab(panel, placement, zone) : null;
      const shown = tab?.mode;
      if (shown && shown === wanted) {
        const showsOtherChat = shown !== 'pr' && Boolean(tab.targetDirectory || tab.targetSessionId);
        if (!showsOtherChat || arrived) continue;
        state.closeContextZone(normalizedDirectory, zone, { onlyHere: true });
        state.openContextSurface(normalizedDirectory, shown);
        continue;
      }
      if (shown === wanted || (shown && !canShareContextPanel(shown))) continue;
      if (wanted && available.includes(wanted)) state.openContextSurface(normalizedDirectory, wanted);
      else if (shown) state.closeContextZone(normalizedDirectory, zone, { onlyHere: true });
    }
    if (!get().sharedPanelsFollowedChat) set({ sharedPanelsFollowedChat: true });
  },

  setWorkStatusSectionExpanded: (sectionId, expanded) => {
    set((state) => (
      state.workStatusExpandedSections[sectionId] === expanded
        ? state
        : {
          workStatusExpandedSections: {
            ...state.workStatusExpandedSections,
            [sectionId]: expanded,
          },
        }
    ));
  },

  setMessageQueueExpanded: (expanded) => {
    set((state) => (state.messageQueueExpanded === expanded ? state : { messageQueueExpanded: expanded }));
  },

  setWorkStatusScrollTop: (scrollTop) => {
    const workStatusScrollTop = Math.max(0, scrollTop);
    set((state) => (state.workStatusScrollTop === workStatusScrollTop ? state : { workStatusScrollTop }));
  },

  setWorkStatusPanelEnabled: (enabled) => {
    set({ workStatusPanelEnabled: enabled });
  },

  setWorkStatusPanelVisible: (visible) => {
    set((state) => (state.workStatusPanelVisible === visible ? state : { workStatusPanelVisible: visible }));
  },

  setWorkStatusPanelFits: (fits) => {
    set((state) => {
      if (state.workStatusPanelFits === fits) return state;
      return fits
        ? { workStatusPanelFits: true, workStatusOverlayOpen: false }
        : { workStatusPanelFits: false };
    });
  },

  setWorkStatusOverlayOpen: (open) => {
    set((state) => (state.workStatusOverlayOpen === open ? state : { workStatusOverlayOpen: open }));
  },

  setWorkStatusSectionVisible: (sectionId, visible) => {
    set((state) => {
      const hidden = state.workStatusHiddenSections;
      const isHidden = hidden.includes(sectionId);
      if (visible === !isHidden) return state;
      return {
        workStatusHiddenSectionsExplicit: true,
        workStatusHiddenSections: visible
          ? hidden.filter((entry) => entry !== sectionId)
          : [...hidden, sectionId],
      };
    });
  },

  setWorkStatusHiddenSections: (sectionIds) => {
    set({ workStatusHiddenSections: [...new Set(sectionIds)], workStatusHiddenSectionsExplicit: true });
  },

  setMobileWorkStatusSectionVisible: (sectionId, visible) => {
    set((state) => {
      const hidden = state.mobileWorkStatusHiddenSections;
      if (visible === !hidden.includes(sectionId)) return state;
      return {
        mobileWorkStatusHiddenSections: visible
          ? hidden.filter((entry) => entry !== sectionId)
          : [...hidden, sectionId],
      };
    });
  },

  setMobileWorkStatusHiddenSections: (sectionIds) => {
    set({ mobileWorkStatusHiddenSections: [...new Set(sectionIds)] });
  },

  setWorkStatusSectionOrder: (sectionIds) => {
    set({ workStatusSectionOrder: sanitizeWorkStatusSectionOrder(sectionIds), workStatusSectionOrderExplicit: true });
  },

  setContextRailSurfaceVisible: (surfaceId, visible) => {
    set((state) => {
      const hidden = state.contextRailHiddenSurfaces;
      const isHidden = hidden.includes(surfaceId);
      if (visible === !isHidden) return state;
      return {
        contextRailHiddenSurfaces: visible
          ? hidden.filter((entry) => entry !== surfaceId)
          : [...hidden, surfaceId],
      };
    });
  },

  setContextRailHiddenSurfaces: (surfaceIds) => {
    set({ contextRailHiddenSurfaces: [...new Set(surfaceIds)] });
  },

  setMobileWorkspaceTabOrder: (order) => {
    set((state) => ({ mobileWorkspaceTabOrder: storedMobileWorkspaceTabOrder(order, state.mobileWorkspaceTabOrder) }));
  },

  setMobileWorkspaceTabVisible: (tab, visible, extensions) => {
    set((state) => {
      const hidden = state.mobileWorkspaceHiddenTabs;
      if (visible) {
        return hidden.includes(tab) ? { mobileWorkspaceHiddenTabs: hidden.filter((entry) => entry !== tab) } : state;
      }
      if (hidden.includes(tab)) return state;
      const shown = shownMobileWorkspaceTabs(state.mobileWorkspaceTabOrder, hidden, extensions);
      if (shown.length <= 1) return state;
      return { mobileWorkspaceHiddenTabs: [...hidden, tab] };
    });
  },
});

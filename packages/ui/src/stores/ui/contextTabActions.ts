import { directoryMayHaveActiveProjectAction, useTerminalStore } from '@/stores/useTerminalStore';
import { clearGuestPendingItem } from '@/lib/guests/item-store';
import { isPluginContextPanelMode, pluginIdFromMode } from '@/lib/surfaces/modes';
import { useFilesViewTabsStore } from '../useFilesViewTabsStore';
import { isVSCodeRuntime } from '@/lib/desktop';
import { discardFileDrafts, readFileDraft } from '@/lib/fileDrafts';
import { commentComparisonScope } from '@/lib/commentLocation';
import { forgetBrowserTabOpenedWithAddress, noteBrowserTabOpenedWithAddress, requestBrowserTabLoad } from '@/lib/browser/devServerWait';
import { CONTEXT_ZONES, getZoneView, resolveZoneActiveTab, resolveZoneActiveTabId, shownContextModes, withZoneView, zoneOfMode } from '@/lib/workspace/zones';
import { openMobileWorkspaceAfterLeave } from '@/lib/mobileWorkspaceTabs';
import { isMobileSurfaceRuntime } from '@/lib/runtimeSurface';
import { useWorkflowPanelStore } from '@/lib/workflows/panel-selection';
import type { ContextPanelTab, ContextPanelDirectoryState, UIStore, UIStoreSlice } from './types';
import {
  normalizeDirectoryPath,
  normalizeContextTargetPath,
  normalizeContextTargetDirectory,
  contextPanelModeKeepsTargetDirectory,
  isTrackerBranchTab,
  normalizePendingDiffScope,
  buildContextPanelTabID,
  createContextPanelTab,
} from './contextTabs';
import {
  touchContextPanelState,
  upsertContextPanelTab,
  closeContextPanelTabs,
  reorderContextPanelTabs,
  setContextPanelTabTargetPath,
  moveContextPanelFileTabs,
  clampContextPanelRoots,
  pushContextZoneReturnEntry,
  clearContextZoneReturnStack,
  pruneContextZoneReturnStacks,
} from './contextPanelState';
import { sharedPanelClosed, sharedPanelShown } from './sharedPanels';

let browserTabSequence = 0;

const noteBrowserTabAddressRequested = (
  byDirectory: Record<string, ContextPanelDirectoryState>,
  directory: string,
  dedupeKey: string,
  url: string,
): void => {
  const tabID = buildContextPanelTabID('browser', dedupeKey);
  if (byDirectory[directory]?.tabs.some((tab) => tab.id === tabID)) {
    requestBrowserTabLoad(directory, tabID, url);
    return;
  }
  noteBrowserTabOpenedWithAddress(directory, tabID);
};

const openFileTab = (state: UIStore, directory: string, filePath: string, preview: boolean) => {
  const tabs = state.contextPanelByDirectory[directory]?.tabs ?? [];
  const previewTab = preview ? tabs.find((tab) => tab.preview && tab.targetPath !== filePath) : undefined;
  if (previewTab?.targetPath && readFileDraft(previewTab.targetPath)) {
    state.pinContextPanelTab(directory, previewTab.id);
  }
  const replacedPreviewPath = previewTab?.targetPath && !readFileDraft(previewTab.targetPath) ? previewTab.targetPath : null;
  const alreadyOpen = tabs.some((tab) => tab.mode === 'file' && tab.targetPath === filePath);
  state.openContextPanelTab(directory, { mode: 'file', targetPath: filePath, preview });
  if (replacedPreviewPath && !alreadyOpen) {
    useFilesViewTabsStore.getState().removeOpenPath(directory, replacedPreviewPath);
  }
};

export const createContextTabActions: UIStoreSlice<
  | 'openContextSurface'
  | 'openContextPanelTab'
  | 'openWorkflowRunInPanel'
  | 'openTrackerItem'
  | 'openContextDiff'
  | 'openCommentLocation'
  | 'openContextFile'
  | 'openContextFileAtLine'
  | 'openContextOverview'
  | 'openContextPreview'
  | 'openAgentBrowserTab'
  | 'openNewContextBrowserTab'
  | 'openContextBrowser'
  | 'setContextPanelTabTargetPath'
  | 'moveContextFilePaths'
  | 'setActiveContextPanelTab'
  | 'reorderContextPanelTabs'
  | 'pinContextPanelTab'
  | 'closeContextPanelTab'
  | 'closeContextFile'
  | 'closeContextPanelTabs'
> = (set, get) => ({
  openContextSurface: (directory, rawMode) => {
    const mode = rawMode === 'diff' ? 'git' : rawMode;
    const normalizedDirectory = normalizeDirectoryPath((directory || '').trim());
    if (!normalizedDirectory) {
      return;
    }

    if (isPluginContextPanelMode(mode)) {
      clearGuestPendingItem(pluginIdFromMode(mode));
    }

    const state = get();
    const placement = state.contextSurfaceZones;
    const panelState = state.contextPanelByDirectory[normalizedDirectory];
    const tabs = panelState?.tabs ?? [];
    const zone = zoneOfMode(placement, mode);
    const zoneView = panelState ? getZoneView(panelState, zone) : null;
    const activeTabId = resolveZoneActiveTabId(tabs, placement, zone, zoneView?.activeTabId ?? null);
    const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;
    if (isPluginContextPanelMode(mode)) {
      if (state.sidebarExtension?.directory === normalizedDirectory && state.sidebarExtension.tab.mode === mode) {
        state.openContextPanelTab(normalizedDirectory, { ...state.sidebarExtension.tab, targetDirectory: null, targetSessionId: null });
      } else if (zoneView?.isOpen && activeTab?.mode === mode) {
        if (activeTab.targetDirectory || activeTab.targetSessionId) {
          state.openContextPanelTab(normalizedDirectory, { ...activeTab, targetDirectory: null, targetSessionId: null }, { reveal: false });
        }
        state.closeContextZone(normalizedDirectory, zone);
      } else {
        const recent = tabs.filter((tab) => tab.mode === mode).reduce<ContextPanelTab | undefined>(
          (best, tab) => !best || tab.touchedAt >= best.touchedAt ? tab : best, undefined,
        );
        state.openContextPanelTab(normalizedDirectory, { ...recent, mode, targetDirectory: null, targetSessionId: null }, { recordReturn: false });
      }
      return;
    }
    const clearTerminalTarget = () => {
      if (mode === 'terminal') {
        const terminalTab = tabs.find((tab) => tab.mode === 'terminal') ?? null;
        const targetDirectory = terminalTab?.targetDirectory ?? null;
        if (targetDirectory) {
          const targetState = useTerminalStore.getState().getDirectoryState(targetDirectory);
          if (directoryMayHaveActiveProjectAction(targetState)) {
            return;
          }
        }
        state.openContextPanelTab(normalizedDirectory, { mode: 'terminal', targetDirectory: null }, { reveal: false });
      }
    };

    if (zoneView?.isOpen && activeTab?.mode === mode) {
      clearTerminalTarget();
      state.closeContextZone(normalizedDirectory, zone);
      return;
    }

    if (mode === 'file' && !state.contextEditorTreeVisible
      && !tabs.some((tab) => tab.mode === 'file' && tab.targetPath)) {
      set({ contextEditorTreeVisible: true });
    }

    const tabsOfMode = tabs.filter((tab) => tab.mode === mode);
    if (tabsOfMode.length > 0) {
      clearTerminalTarget();
      const mostRecent = tabsOfMode.reduce((best, tab) => (tab.touchedAt >= best.touchedAt ? tab : best));
      if (mode === 'walkthrough' && mostRecent.targetDirectory) {
        state.openContextPanelTab(normalizedDirectory, {
          mode,
          targetPath: mostRecent.targetPath,
          stagedDiff: mostRecent.stagedDiff,
          diffScope: mostRecent.diffScope,
          targetDirectory: null,
        }, { recordReturn: false });
        return;
      }
      state.setActiveContextPanelTab(normalizedDirectory, mostRecent.id);
      return;
    }

    if (mode === 'chat') {
      return;
    }

    state.openContextPanelTab(normalizedDirectory, { mode }, { recordReturn: false });
  },

  openWorkflowRunInPanel: async (directory, selectionKey, runId, scope, revalidate) => {
    const key = normalizeDirectoryPath(directory.trim());
    if (!key) return false;
    const opening = get().isMobile ? openMobileWorkspaceAfterLeave({ tab: 'workflows' }, revalidate) : null;
    if (opening) {
      if (!await opening) return 'cancelled';
    } else {
      if (isMobileSurfaceRuntime()) return false;
      get().openContextPanelTab(directory, { mode: 'workflows' });
      const state = get();
      if (!shownContextModes(state.contextPanelByDirectory[key], state.contextSurfaceZones).has('workflows')) return false;
    }
    const workflow = useWorkflowPanelStore.getState();
    workflow.select(selectionKey, runId);
    workflow.reveal(scope);
    return true;
  },

  openContextPanelTab: (directory, tab, options) => {
    const normalizedDirectory = normalizeDirectoryPath((directory || '').trim());
    if (!normalizedDirectory) {
      return;
    }

    const rawTargetDirectory = tab.mode !== 'chat' && contextPanelModeKeepsTargetDirectory(tab.mode)
      ? normalizeContextTargetDirectory(tab.targetDirectory)
      : null;
    const resolvedTargetDirectory = rawTargetDirectory === normalizedDirectory ? null : rawTargetDirectory;
    const nextTab = tab.mode === 'diff' && !resolvedTargetDirectory
      ? {
          ...tab,
          mode: 'git' as const,
          targetDirectory: null,
        }
      : tab.mode !== 'chat' && contextPanelModeKeepsTargetDirectory(tab.mode)
        ? {
            ...tab,
            targetDirectory: resolvedTargetDirectory,
          }
        : tab;

    const reveals = options?.reveal !== false;
    const showsFile = nextTab.mode === 'file' && Boolean(nextTab.targetPath) && reveals;

    set((state) => {
      const slot = state.sidebarExtension;
      if (slot?.directory === normalizedDirectory && slot.tab.mode === nextTab.mode) {
        const requested = createContextPanelTab(nextTab);
        if (requested.id === slot.tab.id) {
          return {
            sidebarExtension: {
              ...slot,
              tab: {
                ...requested,
                mode: slot.tab.mode,
                targetPath: requested.targetPath ?? slot.tab.targetPath,
                sessionTitleFallback: requested.sessionTitleFallback ?? slot.tab.sessionTitleFallback,
              },
            },
            isSidebarOpen: reveals || state.isSidebarOpen,
          };
        }
      }
      const placement = state.contextSurfaceZones;
      const prev = state.contextPanelByDirectory[normalizedDirectory];
      const current = touchContextPanelState(prev, placement);
      const zone = zoneOfMode(placement, nextTab.mode);
      const prevView = getZoneView(current, zone);
      const prevActiveTab = prevView.isOpen ? resolveZoneActiveTab(current, placement, zone) : null;
      const contextZoneReturnStack = !reveals
        ? state.contextZoneReturnStack
        : options?.recordReturn === false
          ? clearContextZoneReturnStack(state.contextZoneReturnStack, normalizedDirectory, zone)
          : pushContextZoneReturnEntry(state.contextZoneReturnStack, normalizedDirectory, zone, prevActiveTab, nextTab.mode);
      const byDirectory = {
        ...state.contextPanelByDirectory,
        [normalizedDirectory]: upsertContextPanelTab(current, nextTab, placement, options),
      };

      const clamped = clampContextPanelRoots(byDirectory, 20);
      const opened = {
        contextPanelByDirectory: clamped,
        contextZoneReturnStack: pruneContextZoneReturnStacks(contextZoneReturnStack, clamped),
        contextEditorVisible: showsFile || state.contextEditorVisible,
      };
      return reveals ? { ...opened, ...sharedPanelShown(state, nextTab.mode) } : opened;
    });
  },

  openTrackerItem: (directory, item) => {
    const normalizedDirectory = normalizeDirectoryPath((directory || '').trim());
    const url = item.url.trim();
    if (!normalizedDirectory || !url) {
      return null;
    }

    const dedupeKey = `tracker:${item.key}`;
    const targetDirectory = normalizeContextTargetDirectory(item.targetDirectory);
    set((state) => {
      const placement = state.contextSurfaceZones;
      const current = touchContextPanelState(state.contextPanelByDirectory[normalizedDirectory], placement);
      const zone = zoneOfMode(placement, 'pr');
      const prevView = getZoneView(current, zone);
      const prevActiveTab = prevView.isOpen ? resolveZoneActiveTab(current, placement, zone) : null;
      const contextZoneReturnStack = pushContextZoneReturnEntry(
        state.contextZoneReturnStack,
        normalizedDirectory,
        zone,
        prevActiveTab,
        'pr',
      );
      const withBranch = current.tabs.some(isTrackerBranchTab)
        ? current
        : upsertContextPanelTab(current, { mode: 'pr' }, placement, { reveal: false });
      const byDirectory = {
        ...state.contextPanelByDirectory,
        [normalizedDirectory]: upsertContextPanelTab(withBranch, {
          mode: 'pr',
          targetPath: url,
          dedupeKey,
          label: item.label,
          targetDirectory: targetDirectory === normalizedDirectory ? null : targetDirectory,
        }, placement),
      };
      const clamped = clampContextPanelRoots(byDirectory, 20);
      return {
        contextPanelByDirectory: clamped,
        contextZoneReturnStack: pruneContextZoneReturnStacks(contextZoneReturnStack, clamped),
        ...sharedPanelShown(state, 'pr'),
      };
    });
    return buildContextPanelTabID('pr', dedupeKey);
  },

  openContextDiff: (directory, filePath, staged = false, scope = null) => {
    const normalizedDirectory = normalizeDirectoryPath((directory || '').trim());
    const normalizedFilePath = (filePath || '').trim();
    if (!normalizedDirectory || !normalizedFilePath) {
      return;
    }

    const diffScope = normalizePendingDiffScope(scope) ?? (staged ? 'staged' : 'working');

    get().openContextPanelTab(normalizedDirectory, {
      mode: 'git',
      targetPath: normalizedFilePath,
      stagedDiff: diffScope === 'staged',
      diffScope,
    });
  },

  openCommentLocation: (request) => {
    set({ pendingCommentLocation: request });
    get().openContextDiff(request.directory, request.filePath, false, commentComparisonScope(request.origin));
  },

  openContextFile: (directory, filePath, options) => {
    const normalizedDirectory = normalizeDirectoryPath((directory || '').trim());
    const normalizedFilePath = normalizeContextTargetPath(filePath);
    if (!normalizedDirectory || !normalizedFilePath) {
      return;
    }

    openFileTab(get(), normalizedDirectory, normalizedFilePath, options?.preview === true);
    get().setPendingFileFocusPath(normalizedFilePath);
    get().setPendingFileNavigation(null);
    if (options?.expanded) {
      const zone = zoneOfMode(get().contextSurfaceZones, 'file');
      const panel = get().contextPanelByDirectory[normalizedDirectory];
      if (panel && get().expandedContextZone !== zone) {
        get().toggleContextPanelExpanded(normalizedDirectory, zone);
      }
    }
  },

  openContextFileAtLine: (directory, filePath, line, column, options) => {
    const normalizedDirectory = normalizeDirectoryPath((directory || '').trim());
    const normalizedFilePath = normalizeContextTargetPath(filePath);
    const normalizedLine = Number.isFinite(line) ? Math.max(1, Math.trunc(line)) : 1;
    const normalizedColumn = Number.isFinite(column) ? Math.max(1, Math.trunc(column as number)) : 1;
    if (!normalizedDirectory || !normalizedFilePath) {
      return;
    }

    openFileTab(get(), normalizedDirectory, normalizedFilePath, options?.preview === true);
    get().setPendingFileFocusPath(null);
    get().setPendingFileNavigation({
      path: normalizedFilePath,
      line: normalizedLine,
      column: normalizedColumn,
    });
  },

  openContextOverview: (directory) => {
    const normalizedDirectory = normalizeDirectoryPath((directory || '').trim());
    if (!normalizedDirectory) {
      return;
    }

    get().openContextPanelTab(normalizedDirectory, { mode: 'context' });
  },

  openContextPreview: (directory, url) => {
    const normalizedDirectory = normalizeDirectoryPath((directory || '').trim());
    const normalizedUrl = (url || '').trim();
    if (!normalizedDirectory || !normalizedUrl || isVSCodeRuntime()) {
      return;
    }

    noteBrowserTabAddressRequested(get().contextPanelByDirectory, normalizedDirectory, normalizedUrl, normalizedUrl);
    get().openContextPanelTab(normalizedDirectory, {
      mode: 'browser',
      targetPath: normalizedUrl,
      dedupeKey: normalizedUrl,
      label: null,
    });
  },

  openAgentBrowserTab: (directory, url, ownerSessionId, options) => {
    const normalizedDirectory = normalizeDirectoryPath((directory || '').trim());
    if (!normalizedDirectory || isVSCodeRuntime()) return null;
    browserTabSequence += 1;
    const dedupeKey = `browser:agent:${Date.now()}-${browserTabSequence}`;
    if (url.trim()) noteBrowserTabAddressRequested(get().contextPanelByDirectory, normalizedDirectory, dedupeKey, url.trim());
    get().openContextPanelTab(normalizedDirectory, {
      mode: 'browser',
      targetPath: url.trim(),
      dedupeKey,
      label: null,
      ownerSessionId,
      usesUserLogins: options?.usesUserLogins === true,
    }, { reveal: false });
    return buildContextPanelTabID('browser', dedupeKey);
  },

  openNewContextBrowserTab: (directory) => {
    const normalizedDirectory = normalizeDirectoryPath((directory || '').trim());
    if (!normalizedDirectory || isVSCodeRuntime()) return;
    browserTabSequence += 1;
    get().openContextPanelTab(normalizedDirectory, {
      mode: 'browser',
      targetPath: '',
      dedupeKey: `browser:new:${Date.now()}-${browserTabSequence}`,
      label: null,
    });
  },

  openContextBrowser: (directory, url = '', options) => {
    const normalizedDirectory = normalizeDirectoryPath((directory || '').trim());
    if (!normalizedDirectory || isVSCodeRuntime()) return;
    const targetUrl = typeof url === 'string' && url.trim().length > 0 ? url.trim() : '';
    if (targetUrl) noteBrowserTabAddressRequested(get().contextPanelByDirectory, normalizedDirectory, targetUrl, targetUrl);
    get().openContextPanelTab(normalizedDirectory, {
      mode: 'browser',
      targetPath: targetUrl,
      dedupeKey: targetUrl || 'browser',
      label: null,
    }, options);
  },

  setContextPanelTabTargetPath: (directory, tabID, targetPath) => {
    const normalizedDirectory = normalizeDirectoryPath((directory || '').trim());
    const normalizedTabID = (tabID || '').trim();
    if (!normalizedDirectory || !normalizedTabID) return;
    set((state) => {
      const current = state.contextPanelByDirectory[normalizedDirectory];
      if (!current) return state;
      return {
        contextPanelByDirectory: {
          ...state.contextPanelByDirectory,
          [normalizedDirectory]: setContextPanelTabTargetPath(current, normalizedTabID, targetPath),
        },
      };
    });
  },

  moveContextFilePaths: (directory, fromPath, toPath, filesRoot = directory) => {
    const normalizedDirectory = normalizeDirectoryPath((directory || '').trim());
    const normalizedFrom = normalizeContextTargetPath(fromPath);
    const normalizedTo = normalizeContextTargetPath(toPath);
    if (!normalizedDirectory || !normalizedFrom || !normalizedTo || normalizedFrom === normalizedTo) return;
    set((state) => {
      const current = state.contextPanelByDirectory[normalizedDirectory];
      if (!current) return state;
      const next = moveContextPanelFileTabs(current, normalizedFrom, normalizedTo);
      if (next === current) return state;
      return {
        contextPanelByDirectory: {
          ...state.contextPanelByDirectory,
          [normalizedDirectory]: next,
        },
      };
    });
    useFilesViewTabsStore.getState().movePaths(normalizeDirectoryPath(filesRoot.trim()), normalizedFrom, normalizedTo);
  },

  setActiveContextPanelTab: (directory, tabID) => {
    const normalizedDirectory = normalizeDirectoryPath((directory || '').trim());
    const normalizedTabID = (tabID || '').trim();
    if (!normalizedDirectory || !normalizedTabID) {
      return;
    }

    set((state) => {
      const prev = state.contextPanelByDirectory[normalizedDirectory];
      const current = touchContextPanelState(prev, state.contextSurfaceZones);
      const targetTab = current.tabs.find((tab) => tab.id === normalizedTabID);
      if (!targetTab) {
        return state;
      }

      const showsFile = targetTab.mode === 'file' && Boolean(targetTab.targetPath);
      const zone = zoneOfMode(state.contextSurfaceZones, targetTab.mode);
      const view = getZoneView(current, zone);
      const prevActiveTab = view.isOpen ? resolveZoneActiveTab(current, state.contextSurfaceZones, zone) : null;
      const sameModeSwitch = view.isOpen && prevActiveTab?.mode === targetTab.mode;

      if (view.activeTabId === normalizedTabID && view.isOpen) {
        return showsFile ? { contextEditorVisible: true } : state;
      }

      const contextZoneReturnStack = sameModeSwitch
        ? state.contextZoneReturnStack
        : clearContextZoneReturnStack(state.contextZoneReturnStack, normalizedDirectory, zone);

      const byDirectory = {
        ...state.contextPanelByDirectory,
        [normalizedDirectory]: withZoneView({
          ...current,
          touchedAt: Date.now(),
          tabs: current.tabs.map((tab) => (tab.id === normalizedTabID
            ? { ...tab, touchedAt: Date.now() }
            : tab)),
        }, zone, { isOpen: true, activeTabId: normalizedTabID }),
      };

      const clamped = clampContextPanelRoots(byDirectory, 20);
      return {
        contextPanelByDirectory: clamped,
        contextZoneReturnStack: pruneContextZoneReturnStacks(contextZoneReturnStack, clamped),
        contextEditorVisible: showsFile || state.contextEditorVisible,
        ...sharedPanelShown(state, targetTab.mode),
      };
    });
  },

  reorderContextPanelTabs: (directory, activeTabID, overTabID) => {
    const normalizedDirectory = normalizeDirectoryPath((directory || '').trim());
    const normalizedActiveTabID = (activeTabID || '').trim();
    const normalizedOverTabID = (overTabID || '').trim();
    if (!normalizedDirectory || !normalizedActiveTabID || !normalizedOverTabID) {
      return;
    }

    set((state) => {
      const prev = state.contextPanelByDirectory[normalizedDirectory];
      const current = touchContextPanelState(prev, state.contextSurfaceZones);
      if (!current.tabs.some((tab) => tab.id === normalizedActiveTabID) || !current.tabs.some((tab) => tab.id === normalizedOverTabID)) {
        return state;
      }

      const next = reorderContextPanelTabs(current, normalizedActiveTabID, normalizedOverTabID);
      if (next.tabs === current.tabs) {
        return state;
      }

      const byDirectory = {
        ...state.contextPanelByDirectory,
        [normalizedDirectory]: next,
      };

      return { contextPanelByDirectory: clampContextPanelRoots(byDirectory, 20) };
    });
  },

  pinContextPanelTab: (directory, tabID) => {
    const normalizedDirectory = normalizeDirectoryPath((directory || '').trim());
    if (!normalizedDirectory) return;
    set((state) => {
      const current = state.contextPanelByDirectory[normalizedDirectory];
      if (!current?.tabs.some((tab) => tab.id === tabID && tab.preview)) return state;
      return {
        contextPanelByDirectory: {
          ...state.contextPanelByDirectory,
          [normalizedDirectory]: {
            ...current,
            tabs: current.tabs.map((tab) => (tab.id === tabID ? { ...tab, preview: false } : tab)),
          },
        },
      };
    });
  },

  closeContextPanelTab: (directory, tabID) => {
    get().closeContextPanelTabs(directory, [tabID]);
  },

  closeContextFile: (directory, filePath) => {
    const normalizedDirectory = normalizeDirectoryPath((directory || '').trim());
    const normalizedFilePath = normalizeContextTargetPath(filePath);
    if (!normalizedDirectory || !normalizedFilePath) {
      return;
    }
    const tab = get().contextPanelByDirectory[normalizedDirectory]?.tabs
      .find((candidate) => candidate.mode === 'file' && candidate.targetPath === normalizedFilePath);
    if (tab) {
      get().closeContextPanelTabs(normalizedDirectory, [tab.id]);
      return;
    }
    useFilesViewTabsStore.getState().removeOpenPath(normalizedDirectory, normalizedFilePath);
  },

  closeContextPanelTabs: (directory, tabIds, options) => {
    const normalizedDirectory = normalizeDirectoryPath((directory || '').trim());
    const branchTabIds = new Set((get().contextPanelByDirectory[normalizedDirectory]?.tabs ?? [])
      .filter(isTrackerBranchTab)
      .map((tab) => tab.id));
    const normalizedTabIds = (tabIds ?? [])
      .map((id) => (id || '').trim())
      .filter((id) => id.length > 0 && !branchTabIds.has(id));
    if (!normalizedDirectory || normalizedTabIds.length === 0) {
      return;
    }

    const closedTabs = normalizedTabIds
      .map((id) => get().contextPanelByDirectory[normalizedDirectory]?.tabs.find((tab) => tab.id === id))
      .filter((tab): tab is ContextPanelTab => Boolean(tab));

    set((state) => {
      const placement = state.contextSurfaceZones;
      const prev = state.contextPanelByDirectory[normalizedDirectory];
      const slot = state.sidebarExtension;
      const localSlot = slot?.directory === normalizedDirectory ? slot : null;
      const closedSlot = localSlot && normalizedTabIds.includes(localSlot.tab.id) ? localSlot : null;
      const sidebarPatch = closedSlot ? { sidebarExtension: null } : {};
      if (!prev?.tabs.some((tab) => normalizedTabIds.includes(tab.id))) {
        if (!closedSlot) return state;
        if (options?.onlyHere || shownContextModes(prev, placement).has(closedSlot.tab.mode)) return sidebarPatch;
        return { ...sidebarPatch, ...sharedPanelClosed(state, closedSlot.tab.mode) };
      }

      const current = touchContextPanelState(prev, placement);
      const next = closeContextPanelTabs(current, normalizedTabIds, placement);
      let contextZoneReturnStack = state.contextZoneReturnStack;

      for (const zone of CONTEXT_ZONES) {
        if (getZoneView(current, zone).isOpen && !getZoneView(next, zone).isOpen) {
          contextZoneReturnStack = clearContextZoneReturnStack(contextZoneReturnStack, normalizedDirectory, zone);
        }
      }

      const byDirectory = {
        ...state.contextPanelByDirectory,
        [normalizedDirectory]: next,
      };

      const clamped = clampContextPanelRoots(byDirectory, 20);
      const closed = {
        ...sidebarPatch,
        contextPanelByDirectory: clamped,
        contextZoneReturnStack: pruneContextZoneReturnStacks(contextZoneReturnStack, clamped),
      };
      if (options?.onlyHere) return closed;
      const previouslyShown = shownContextModes(current, placement);
      const stillShown = shownContextModes(next, placement);
      if (closedSlot) previouslyShown.add(closedSlot.tab.mode);
      else if (localSlot) stillShown.add(localSlot.tab.mode);
      return [...previouslyShown]
        .filter((mode) => !stillShown.has(mode))
        .reduce((patch, mode) => ({ ...patch, ...sharedPanelClosed({ ...state, ...patch }, mode) }), closed);
    });

    for (const tab of closedTabs) {
      if (tab.mode === 'browser') forgetBrowserTabOpenedWithAddress(normalizedDirectory, tab.id);
      if (tab.mode === 'file' && tab.targetPath) {
        useFilesViewTabsStore.getState().removeOpenPath(normalizedDirectory, tab.targetPath);
        const openElsewhere = Object.values(get().contextPanelByDirectory)
          .some((panel) => panel.tabs.some((other) => other.mode === 'file' && other.targetPath === tab.targetPath));
        if (!openElsewhere) discardFileDrafts([tab.targetPath]);
      }
    }
  },
});

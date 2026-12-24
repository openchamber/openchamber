import { discardFileDraftsUnder } from '@/lib/fileDrafts';
import { rebaseMovedPath } from '@/lib/filePathMoves';
import { discardFileCommentsUnder } from '@/lib/unfinishedComments';
import { resolveZoneActiveTab, zoneOfMode } from '@/lib/workspace/zones';
import { useFilesViewTabsStore } from '@/stores/useFilesViewTabsStore';
import { normalizeContextPanelDirectoryKey, useUIStore } from '@/stores/useUIStore';

export const isPathAtOrUnder = (path: string, parent: string): boolean => rebaseMovedPath(path, parent, parent) !== null;

export const closeDeletedPath = (directories: { tabs: string; files: string }, deletedPath: string): void => {
  discardFileDraftsUnder(deletedPath);
  discardFileCommentsUnder(deletedPath);

  const filesStore = useFilesViewTabsStore.getState();
  const selectedPath = filesStore.byRoot[directories.files]?.selectedPath;
  const panelKey = normalizeContextPanelDirectoryKey(directories.tabs);
  const deletedTabIds = (useUIStore.getState().contextPanelByDirectory[panelKey]?.tabs ?? [])
    .filter((tab) => tab.mode === 'file' && tab.targetPath && isPathAtOrUnder(tab.targetPath, deletedPath))
    .map((tab) => tab.id);
  useUIStore.getState().closeContextPanelTabs(directories.tabs, deletedTabIds);
  filesStore.removeOpenPathsByPrefix(directories.files, deletedPath);

  if (!selectedPath || !isPathAtOrUnder(selectedPath, deletedPath)) return;
  const { contextPanelByDirectory, contextSurfaceZones } = useUIStore.getState();
  const panel = contextPanelByDirectory[panelKey];
  const activeTab = panel ? resolveZoneActiveTab(panel, contextSurfaceZones, zoneOfMode(contextSurfaceZones, 'file')) : null;
  if (activeTab?.mode === 'file' && activeTab.targetPath && !isPathAtOrUnder(activeTab.targetPath, deletedPath)) {
    filesStore.setSelectedPath(directories.files, activeTab.targetPath);
  }
};

import React from 'react';

import { getAncestorPaths } from '@/components/views/files/view/fileViewPaths';
import { normalizeContextPanelDirectoryKey, useUIStore } from '@/stores/useUIStore';

export const useFileTreeDirectoryReveal = ({
  root, panelRoot, selectedPath, shownFolders, expandPaths, refreshRoot, setSearchQuery,
}: {
  root: string;
  panelRoot: string;
  selectedPath: string | null;
  shownFolders: Set<string>;
  expandPaths: (root: string, paths: string[]) => void;
  refreshRoot: () => Promise<void>;
  setSearchQuery: (value: string) => void;
}): string | null => {
  const pendingDirectoryReveal = useUIStore((state) => state.pendingDirectoryReveal);
  const pendingFilePath = useUIStore((state) => state.pendingFileNavigation?.path ?? state.pendingFileFocusPath);
  const [selectedDirectoryPath, setSelectedDirectoryPath] = React.useState<string | null>(null);
  const previousSelectedPath = React.useRef(selectedPath);

  React.useEffect(() => {
    if (selectedPath !== previousSelectedPath.current) {
      previousSelectedPath.current = selectedPath;
      setSelectedDirectoryPath(null);
    }
  }, [selectedPath]);
  React.useEffect(() => {
    if (pendingFilePath) setSelectedDirectoryPath(null);
  }, [pendingFilePath]);
  React.useEffect(() => {
    if (!pendingDirectoryReveal || !root || pendingDirectoryReveal.directory !== normalizeContextPanelDirectoryKey(panelRoot)) return;
    const { path, hiddenFolder } = pendingDirectoryReveal;
    if (path !== root) expandPaths(root, [...getAncestorPaths(path, root), path]);
    if (hiddenFolder && !shownFolders.has(hiddenFolder)) {
      shownFolders.add(hiddenFolder);
      void refreshRoot();
    }
    setSearchQuery('');
    setSelectedDirectoryPath(path);
    useUIStore.setState({ pendingDirectoryReveal: null });
  }, [expandPaths, panelRoot, pendingDirectoryReveal, refreshRoot, root, setSearchQuery, shownFolders]);

  return selectedDirectoryPath;
};

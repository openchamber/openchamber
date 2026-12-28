import React from 'react';

import { getAncestorPaths } from '@/components/views/files/view/fileViewPaths';
import { normalizeContextPanelDirectoryKey, useUIStore } from '@/stores/useUIStore';

export const useFileTreeDirectoryReveal = ({
  root, panelRoot, selectedPath, expandPaths, setSearchQuery,
}: {
  root: string;
  panelRoot: string;
  selectedPath: string | null;
  expandPaths: (root: string, paths: string[]) => void;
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
    const { path } = pendingDirectoryReveal;
    if (path !== root) expandPaths(root, [...getAncestorPaths(path, root), path]);
    setSearchQuery('');
    setSelectedDirectoryPath(path);
    useUIStore.setState({ pendingDirectoryReveal: null });
  }, [expandPaths, panelRoot, pendingDirectoryReveal, root, setSearchQuery]);

  return selectedDirectoryPath;
};

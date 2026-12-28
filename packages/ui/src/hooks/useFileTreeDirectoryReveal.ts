import React from 'react';

import { getAncestorPaths, isPathWithinRoot, normalizePath } from '@/components/views/files/view/fileViewPaths';
import { useUIStore } from '@/stores/useUIStore';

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
  const setPendingDirectoryReveal = useUIStore((state) => state.setPendingDirectoryReveal);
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
    if (!pendingDirectoryReveal || !root || normalizePath(pendingDirectoryReveal.directory) !== panelRoot) return;
    if (!isPathWithinRoot(pendingDirectoryReveal.path, root)) return;
    const path = normalizePath(pendingDirectoryReveal.path);
    if (path !== root) expandPaths(root, [...getAncestorPaths(path, root), path]);
    setSearchQuery('');
    setSelectedDirectoryPath(path);
    setPendingDirectoryReveal(null);
  }, [expandPaths, panelRoot, pendingDirectoryReveal, root, setPendingDirectoryReveal, setSearchQuery]);

  return selectedDirectoryPath;
};

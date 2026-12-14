import React from "react";

import { useFilesViewTabsStore } from "@/stores/useFilesViewTabsStore";
import { normalizePath } from "@/components/layout/sidebarFilesTree/treePaths";
import type { createFileTreeDisclosure } from "../../../../ui/file-tree-disclosure";
import type { FileTreeListHandle } from "./useVirtualFileTree";

/** The part of NSH's folder disclosure (`src/ui/file-tree-disclosure.tsx`) the toggle drives. */
export type FileTreeToggleDisclosure = Pick<ReturnType<typeof createFileTreeDisclosure>, "toggle">;

/**
 * A folder press: the disclosure clips the folder's children open or closed, the rows after it
 * slide and stay drawn until the motion settles, and an unlisted folder loads. React builds the
 * motion with `useFileTreeDisclosure(treeListRef, { onSettled })` on the list's DOM; NSH's
 * disclosure is `createFileTreeDisclosure`, which the tree component makes (it owns signals and
 * a cleanup, so it cannot live inside a hook) and passes as `disclosure`, with
 * `onSettled: () => clearSlidingRowPaths()` from this hook's result. The rows that slide are the
 * drawn rows after the folder, which `treeListRef`'s handle lists (React queried the list's
 * mounted `[data-tree-disclosure-path]` rows).
 */
export const useFileTreeToggle = ({
  root,
  treeListRef,
  loadedDirsRef,
  loadDirectory,
  disclosure,
}: {
  root: string;
  treeListRef: React.RefObject<FileTreeListHandle | null>;
  loadedDirsRef: React.RefObject<Set<string>>;
  loadDirectory: (dirPath: string) => Promise<void>;
  disclosure: FileTreeToggleDisclosure;
}) => {
  const toggleExpandedPath = useFilesViewTabsStore((state) => state.toggleExpandedPath);
  const [slidingRowPaths, setSlidingRowPaths] = React.useState<readonly string[] | null>(null);
  const clearSlidingRowPaths = React.useCallback(() => setSlidingRowPaths(null), []);
  const toggleDirectory = React.useCallback(async (dirPath: string) => {
    const normalized = normalizePath(dirPath);
    if (!root) return;

    const expanded = useFilesViewTabsStore.getState().byRoot[root]?.expandedPaths.includes(normalized) ?? false;
    disclosure.toggle(dirPath, expanded, () => {
      const mountedPaths = treeListRef.current?.mountedRowPaths() ?? [];
      setSlidingRowPaths(expanded ? null : mountedPaths.slice(mountedPaths.indexOf(dirPath) + 1));
      toggleExpandedPath(root, normalized);
    });
    if (!loadedDirsRef.current.has(normalized)) {
      await loadDirectory(normalized);
    }
  }, [disclosure, loadDirectory, loadedDirsRef, root, toggleExpandedPath, treeListRef]);

  return { slidingRowPaths, toggleDirectory, clearSlidingRowPaths };
};

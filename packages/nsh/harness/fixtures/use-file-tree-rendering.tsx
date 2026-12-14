import { View } from "nsh";

import { useFileTreeRendering } from "../../src/ui/use-file-tree-rendering";
import type { FileTreeRenderingArgs } from "../../src/ui/use-file-tree-rendering";
import { TREE_CHILDREN, TREE_ERRORS, TREE_EXPANDED, TREE_FRAME, TREE_OPEN, TREE_ROOT, TREE_STATUS } from "../../src/ui/use-file-tree-rendering.states";
import { probe } from "../probe";

const args: FileTreeRenderingArgs = {
  testID: "tree",
  externalActions: { canReveal: true, handleRevealPath: async (path: string) => probe(`reveal:${path}`)() },
  fileDirectory: {
    childrenByDir: TREE_CHILDREN,
    loadDirectory: async (path: string) => probe(`load:${path}`)(),
    loadErrorsByDir: TREE_ERRORS,
    loadedDirsRef: { current: new Set(Object.keys(TREE_CHILDREN)) },
    refreshDirectory: async (path: string) => probe(`refresh:${path}`)(),
  },
  fileOpening: { handleSelectFile: async (node) => probe(`select:${node.path}`)() },
  operations: {
    canCreateFile: true,
    canCreateFolder: true,
    canDelete: true,
    canRename: true,
    handleOpenDialog: (type, data) => probe(`dialog:${type}:${data.path}`)(),
  },
  scope: { gitStatus: TREE_STATUS, root: TREE_ROOT, treeEnabled: true },
  tabs: {
    expandedPathSet: new Set(TREE_EXPANDED),
    openPaths: TREE_OPEN,
    selectedFile: null,
    toggleExpandedPath: (root: string, path: string) => probe(`toggle:${root}:${path}`)(),
  },
  uploads: { canUpload: true, isUploading: false, pickFiles: () => probe("pick")() },
  alwaysShowActions: false,
  files: { downloadFile: async (path: string) => probe(`download:${path}`)() },
  guestActions: [],
  isBrowserClient: false,
  isMobile: false,
};

export function UseFileTreeRenderingFixture() {
  const { treeListRef, renderTree } = useFileTreeRendering(args);
  return (
    <View testID="fixture" class="relative bg-background p-4" style={TREE_FRAME}>
      <View testID="tree" ref={treeListRef} class="flex-col">
        {renderTree(TREE_ROOT, 0)}
      </View>
    </View>
  );
}

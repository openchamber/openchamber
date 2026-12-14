import { TooltipProvider } from "@/components/ui/tooltip";
import { useFileTreeRendering } from "@/components/views/files/view/useFileTreeRendering";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { TREE_CHILDREN, TREE_ERRORS, TREE_EXPANDED, TREE_FRAME, TREE_OPEN, TREE_ROOT, TREE_STATUS } from "../../../src/ui/use-file-tree-rendering.states";
import { Tagger } from "./tag";

const noop = () => undefined;
const noopAsync = async () => undefined;

function Tree() {
  const { t } = useI18n();
  const { treeListRef, renderTree } = useFileTreeRendering({
    externalActions: { canReveal: true, handleRevealPath: noopAsync },
    fileDirectory: {
      childrenByDir: TREE_CHILDREN,
      loadDirectory: noopAsync,
      loadErrorsByDir: TREE_ERRORS,
      loadedDirsRef: { current: new Set(Object.keys(TREE_CHILDREN)) },
      refreshDirectory: noopAsync,
    },
    fileOpening: { handleSelectFile: noopAsync },
    operations: { canCreateFile: true, canCreateFolder: true, canDelete: true, canRename: true, handleOpenDialog: noop },
    scope: { gitStatus: TREE_STATUS, root: TREE_ROOT, treeEnabled: true },
    tabs: { expandedPathSet: new Set(TREE_EXPANDED), openPaths: TREE_OPEN, selectedFile: null, toggleExpandedPath: noop },
    uploads: { canUpload: true, isUploading: false, pickFiles: noop },
    alwaysShowActions: false,
    // SAFETY: renderTree reads only files.downloadFile, which this object provides.
    files: { downloadFile: noopAsync } as never,
    guestActions: [],
    isBrowserClient: false,
    isMobile: false,
    t,
  });
  return <ul ref={treeListRef} data-testid="tree" className="flex flex-col">{renderTree(TREE_ROOT, 0)}</ul>;
}

const children: Record<string, readonly { path: string }[]> = TREE_CHILDREN;

function tag(root: HTMLElement) {
  const walk = (items: Element[], dir: string) => {
    const nodes = children[dir] ?? [];
    items.forEach((item, index) => {
      const node = nodes[index];
      if (!node) return;
      item.setAttribute("data-testid", `tree-${node.path}`);
      const nested = item.querySelector(":scope > ul");
      const rows = [...(nested?.children ?? [])];
      const error = rows.find((row) => row.hasAttribute("data-tree-disclosure-path"));
      error?.setAttribute("data-testid", `tree-${node.path}-error`);
      error?.querySelector("button")?.setAttribute("data-testid", `tree-${node.path}-retry`);
      walk(rows.filter((row) => row !== error), node.path);
    });
  };
  const tree = root.querySelector('[data-testid="tree"]');
  walk([...(tree?.children ?? [])], TREE_ROOT);
}

export function UseFileTreeRenderingFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div data-testid="fixture" style={{ ...TREE_FRAME, position: "relative", padding: 16 }} className="bg-background">
          <Tree />
        </div>
        <Tagger apply={tag} />
      </TooltipProvider>
    </I18nProvider>
  );
}

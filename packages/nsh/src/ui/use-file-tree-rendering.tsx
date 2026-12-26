import { signal, Text, View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import { buildFileTreeStatusIndex } from "@/components/views/files/fileTreeStatus";
import { FILE_TREE_BASE_PADDING_PX, FILE_TREE_INDENT_PX } from "@/components/views/files/fileTreeRow";
import type { FileTreeGitStatus } from "@/components/views/files/fileTreeRow";
import type { useFileDirectory } from "@/components/views/files/view/useFileDirectory";
import type { useFileExternalActions } from "@/components/views/files/view/useFileExternalActions";
import type { useFileOpening } from "@/components/views/files/view/useFileOpening";
import type { useFileOperations } from "@/components/views/files/view/useFileOperations";
import type { useFileScope } from "@/components/views/files/view/useFileScope";
import type { useFileTabs } from "@/components/views/files/view/useFileTabs";
import type { useFileUploads } from "@/components/views/files/view/useFileUploads";
import type { useGuestActions } from "@/hooks/useGuestSurfaces";
import type { RuntimeAPIs } from "@/lib/api/types";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { createFileTreeDisclosure, FileTreeDisclosureBlock } from "./file-tree-disclosure";
import type { FileTreeDisclosureSegment } from "./file-tree-disclosure";
import { FileTreeIndentGuides, useFileTreePane } from "./file-tree-row-parts";
import { Icon } from "./icon";
import { rowTooltip } from "./row-tooltip";
import { Tooltip } from "./tooltip";
import { FileRow } from "./view-file-row";

export type FileTreeRenderingArgs = {
  externalActions: Pick<ReturnType<typeof useFileExternalActions>, "canReveal" | "handleRevealPath">;
  fileDirectory: Pick<ReturnType<typeof useFileDirectory>, "childrenByDir" | "loadDirectory" | "loadErrorsByDir" | "loadedDirsRef" | "refreshDirectory">;
  fileOpening: Pick<ReturnType<typeof useFileOpening>, "handleSelectFile">;
  operations: Pick<ReturnType<typeof useFileOperations>, "canCreateFile" | "canCreateFolder" | "canDelete" | "canRename" | "handleOpenDialog">;
  scope: Pick<ReturnType<typeof useFileScope>, "gitStatus" | "root" | "treeEnabled">;
  tabs: Pick<ReturnType<typeof useFileTabs>, "expandedPathSet" | "openPaths" | "selectedFile" | "toggleExpandedPath">;
  uploads: Pick<ReturnType<typeof useFileUploads>, "canUpload" | "isUploading" | "pickFiles">;
  alwaysShowActions: boolean;
  files: Pick<RuntimeAPIs["files"], "downloadFile">;
  guestActions: ReturnType<typeof useGuestActions>;
  isBrowserClient: boolean;
  isMobile: boolean;
  normalizePath?: (path: string) => string;
  toggleWithMotion?: (path: string, expanded: boolean, commit: () => void) => void;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px]";

const paddingFor = (depth: number) => FILE_TREE_BASE_PADDING_PX + depth * FILE_TREE_INDENT_PX;

type TreeNode = FileTreeRenderingArgs["fileDirectory"]["childrenByDir"][string][number];
/** A drawn row in tree order: the disclosure finds a folder's rows in this list. */
type TreeEntry = { kind: "node"; node: TreeNode; depth: number } | { kind: "error"; directory: string; depth: number };
type Motion = { folder: string; block: Extract<FileTreeDisclosureSegment<TreeEntry>, { kind: "block" }> };

export function useFileTreeRendering(args: FileTreeRenderingArgs) {
  const contextMenuPath = signal<string | null>(null);
  const rightClickMenuPath = signal<string | null>(null);
  const treeList = signal<ViewRef | null>(null);
  const treeListRef = (view: ViewRef) => treeList.set(view);
  // React's useFileTreeDisclosure(treeListRef): a folder's rows clip open and closed while the rows after them slide.
  const disclosure = createFileTreeDisclosure<TreeEntry>({
    pathOf: (entry) => (entry.kind === "node" ? entry.node.path : `${entry.directory}/`),
  });
  const toggleWithMotion = args.toggleWithMotion ?? disclosure.toggle;

  const relative = (path: string) => {
    const root = args.scope.root;
    return path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path;
  };
  const statusIndex = () => buildFileTreeStatusIndex(args.scope.treeEnabled ? args.scope.gitStatus?.files ?? [] : []);
  const getFileStatus = (path: string): FileTreeGitStatus | null => statusIndex().statusByPath.get(relative(path)) ?? null;
  const getFolderBadge = (dirPath: string): { modified: number; added: number } | null => {
    if (!args.scope.gitStatus?.files) return null;
    return statusIndex().badgeByDir.get(relative(dirPath)) ?? null;
  };

  const toggleDirectory = async (dirPath: string) => {
    const normalized = args.normalizePath?.(dirPath) ?? dirPath;
    const root = args.scope.root;
    if (!root) return;
    const expanded = args.tabs.expandedPathSet.has(normalized);
    const commit = () => args.tabs.toggleExpandedPath(root, normalized);
    toggleWithMotion(dirPath, expanded, commit);
    if (!args.fileDirectory.loadedDirsRef.current.has(normalized)) {
      await args.fileDirectory.loadDirectory(normalized);
    }
  };

  const permissions = () => ({
    canRename: args.operations.canRename,
    canCreateFile: args.operations.canCreateFile,
    canCreateFolder: args.operations.canCreateFolder,
    canDelete: args.operations.canDelete,
    canReveal: args.externalActions.canReveal,
  });

  const rowID = (path: string) => (args.testID ? `${args.testID}-${path}` : undefined);

  const entriesOf = (dirPath: string, depth: number, out: TreeEntry[] = []): TreeEntry[] => {
    for (const node of args.fileDirectory.childrenByDir[dirPath] ?? []) {
      out.push({ kind: "node", node, depth });
      if (node.type !== "directory" || !args.tabs.expandedPathSet.has(node.path)) continue;
      if (args.fileDirectory.loadErrorsByDir[node.path]) out.push({ kind: "error", directory: node.path, depth: depth + 1 });
      entriesOf(node.path, depth + 1, out);
    }
    return out;
  };

  /** The tree under `dirPath`, with the moving folder's children inside the disclosure's clip. */
  function renderTree(dirPath: string, depth: number): JSX.Element {
    const segments = disclosure.segments(entriesOf(dirPath, depth));
    const at = segments.findIndex((segment) => segment.kind === "block");
    const block = segments[at];
    const header = segments[at - 1];
    const motion = block?.kind === "block" && header?.kind === "row" && header.row.kind === "node" ? { folder: header.row.node.path, block } : null;
    return renderLevel(dirPath, depth, motion);
  }

  const motionBlock = (motion: Motion, children: JSX.Element) => (
    <FileTreeDisclosureBlock phase={motion.block.phase} onSettled={() => disclosure.settled(motion.block.id)}>{children}</FileTreeDisclosureBlock>
  );

  // A closing folder's children the tree no longer lists, drawn flat inside the clip until it ends.
  const renderClosingEntry = (entry: TreeEntry): JSX.Element => entry.kind === "error"
    ? renderErrorRow(entry.directory, entry.depth - 1, args.fileDirectory.loadErrorsByDir[entry.directory] ?? "")
    : renderNode(entry.node, entry.depth, null, true);

  function renderErrorRow(path: string, depth: number, error: string): JSX.Element {
    return <ErrorRow path={path} depth={depth} error={error} />;
  }

  function ErrorRow(props: { path: string; depth: number; error: string }) {
    const pane = useFileTreePane();
    return (
      <View
        testID={args.testID ? `${args.testID}-${props.path}-error` : undefined}
        class={`sticky start-0 flex-row items-center gap-2 py-1 pe-2 text-muted-foreground ${META}`}
        style={{ paddingLeft: paddingFor(props.depth + 1), width: pane()?.width || undefined }}
      >
        <FileTreeIndentGuides depth={props.depth + 1} />
        <View class="min-w-0 flex-1" tooltip={rowTooltip(props.error)}>
          <Text class="truncate text-status-error">{props.error}</Text>
        </View>
        <Tooltip sideOffset={6} content={<Text>{t("contextTooltips.files.retryFolder")}</Text>}>
          <Button
            testID={args.testID ? `${args.testID}-${props.path}-retry` : undefined}
            variant="ghost"
            size="xs"
            class="h-6 gap-1"
            onPress={() => void args.fileDirectory.refreshDirectory(props.path)}
          >
            <Icon name="refresh" class="size-3.5" />
            <Text>{t("filesView.tree.actions.refreshTitle")}</Text>
          </Button>
        </Tooltip>
      </View>
    );
  }

  function renderLevel(dirPath: string, depth: number, motion: Motion | null): JSX.Element {
    const nodes = args.fileDirectory.childrenByDir[dirPath] ?? [];
    return nodes.map((node) => renderNode(node, depth, motion, false));
  }

  function renderNode(node: TreeNode, depth: number, motion: Motion | null, flat: boolean): JSX.Element {
    const openPathSet = new Set(args.tabs.openPaths);
    const isDir = node.type === "directory";
    const isExpanded = isDir && args.tabs.expandedPathSet.has(node.path);
    const isActive = args.tabs.selectedFile?.path === node.path;
    const error = args.fileDirectory.loadErrorsByDir[node.path];
    const moving = motion?.folder === node.path ? motion : null;
    const children = isDir && isExpanded && !flat ? (
      <View class="flex-col">
        {error ? renderErrorRow(node.path, depth, error) : null}
        {renderLevel(node.path, depth + 1, motion)}
      </View>
    ) : null;
    return (
      <View testID={rowID(node.path)}>
        <FileRow
          guestActions={args.guestActions}
          node={node}
          root={args.scope.root}
          isExpanded={isExpanded}
          isActive={isActive}
          isMobile={args.isMobile}
          isBrowserClient={args.isBrowserClient}
          alwaysShowActions={args.alwaysShowActions}
          depth={depth}
          isOpen={!isDir && openPathSet.has(node.path)}
          status={!isDir ? getFileStatus(node.path) : undefined}
          badge={isDir ? getFolderBadge(node.path) : undefined}
          permissions={permissions()}
          downloadFile={args.files.downloadFile}
          contextMenuPath={contextMenuPath()}
          setContextMenuPath={(path: string | null) => contextMenuPath.set(path)}
          rightClickMenuPath={rightClickMenuPath()}
          setRightClickMenuPath={(path: string | null) => rightClickMenuPath.set(path)}
          onSelect={args.fileOpening.handleSelectFile}
          onToggle={toggleDirectory}
          onRevealPath={args.externalActions.handleRevealPath}
          onOpenDialog={args.operations.handleOpenDialog}
          canUpload={args.uploads.canUpload && !args.uploads.isUploading}
          onPickFiles={args.uploads.pickFiles}
        />
        {moving?.block.phase === "opening" && children ? motionBlock(moving, children) : children}
        {moving?.block.phase === "closing" && !isExpanded ? motionBlock(moving, moving.block.rows.map(renderClosingEntry)) : null}
      </View>
    );
  }

  return { treeListRef, renderTree };
}

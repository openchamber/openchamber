import { cleanup, computed, effect, signal, untracked, View } from "nsh";
import type { JSX, ViewRef } from "nsh";
import { FileDropZone } from "openchamber-native";

import { buildFileTreeRows, type FileTreeRow } from "@/components/layout/fileTreeRows";
import type { FileTreeEntry } from "@/components/layout/fileTreeMoveDrag";
import type { FileNode } from "@/components/layout/sidebarFilesTree/fileNode";
import type { FileTreeDialogType, FileTreeDialogData, useFileTreeDialogs } from "@/components/layout/sidebarFilesTree/useFileTreeDialogs";
import type { useFileTreeDragDrop } from "@/components/layout/sidebarFilesTree/useFileTreeDragDrop";
import type { useFileTreeGitMarks } from "@/components/layout/sidebarFilesTree/useFileTreeGitMarks";
import type { useFileTreeListing } from "@/components/layout/sidebarFilesTree/useFileTreeListing";
import type { useFileTreeOpening } from "@/components/layout/sidebarFilesTree/useFileTreeOpening";
import type { useFileNameSearch } from "@/components/layout/sidebarFilesTree/useFileNameSearch";
import type { FileContentSearchState } from "@/components/views/files/useFileContentSearch";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { FilesAPI } from "@/lib/api/files-api";
import { MAX_OPEN_FILE_BYTES, MAX_OPEN_FILE_LINES } from "@/lib/fileOpenLimits";
import { formatFileSize } from "@/lib/fileSize";
import { panelContentDirectory } from "@/lib/spaces/space-creation-requests";
import type { DraftSpaceTarget } from "@/lib/spaces/space-creation-requests";
import type { GuestActionEntry } from "@/lib/guests/actions";
import { useFilesViewTabsStore } from "@/stores/useFilesViewTabsStore";
import { useUIStore } from "@/stores/useUIStore";

import { currentIntlLocale, t } from "../lib/i18n";
import { memo } from "../state/bind";
import { cx } from "./class-names";
import { FileTreeCrudDialog } from "./file-tree-crud-dialog";
import { createFileTreeDisclosure, FileTreeDisclosureBlock } from "./file-tree-disclosure";
import type { FileTreeDisclosureSegment } from "./file-tree-disclosure";
import { getRelativePath } from "@/components/layout/sidebarFilesTree/treePaths";
import { fileTreeDropZone } from "./file-tree-drop";
import { FileTreeDropIndicator } from "./file-tree-drop-indicator";
import { FileTreeErrorRow } from "./file-tree-error-row";
import { createFileTreeOpening } from "./file-tree-opening";
import { createFileTreeMoveGesture } from "./file-tree-move-gesture";
import { FileTreeFallbackList } from "./file-tree-fallback-list";
import { FileTreeMoveDialog } from "./file-tree-move-dialog";
import { FileTreeSearchField, type FileTreeSearchFieldProps, type FileTreeSearchMode } from "./file-tree-search-field";
import { createFileTreeSideways } from "./file-tree-sideways";
import { FileTreeToolbar } from "./file-tree-toolbar";
import { ScrollableOverlay } from "./scrollable-overlay";
import { MemoizedFileRow } from "./sidebar-files-tree-file-row";
import type { FileRowProps } from "./sidebar-files-tree-file-row";
import { SpacePreparing } from "./space-preparing";
import { toast } from "./toast";

export type SidebarFiles = Partial<Pick<FilesAPI, "searchContents" | "revealPath" | "writeFile" | "createDirectory" | "rename" | "delete" | "downloadFile" | "readFile" | "statFile">>;
type Listing = Pick<ReturnType<typeof useFileTreeListing>, "childrenByDir" | "loadErrorsByDir" | "refreshRoot" | "refreshDirectory">;
type OpenFile = ReturnType<typeof useFileTreeOpening>["handleOpenFile"];
type OpenMatch = ReturnType<typeof useFileTreeOpening>["handleOpenMatch"];
export type SidebarFileScope = { directory: string; panelDirectory: string };
type Opening = {
  openedMatch: ReturnType<typeof useFileTreeOpening>["openedMatch"];
  openFile: (scope: SidebarFileScope, ...args: Parameters<OpenFile>) => ReturnType<OpenFile>;
  openMatch: (scope: SidebarFileScope, ...args: Parameters<OpenMatch>) => ReturnType<OpenMatch>;
};
type NameSearch = ReturnType<typeof useFileNameSearch>;
type Marks = ReturnType<typeof useFileTreeGitMarks>;
type Dialogs = ReturnType<typeof useFileTreeDialogs>;
type Upload = { canUpload: boolean; uploadingDirectory: string | null; pickFiles: (directory: string) => void; uploadElements?: JSX.Element };
type DragDrop = Pick<ReturnType<typeof useFileTreeDragDrop>, "canMove" | "dropTarget" | "moveDragPath" | "moveDropTarget" | "pendingMove" | "setPendingMove" | "setDropTarget" | "setMoveDropTarget" | "handleConfirmMove"> & Partial<Pick<FileRowProps, "onDropFiles" | "onDropStart" | "onMoveDragChange" | "onMoveDrop">> & {
  moveTargetFor?: (source: FileTreeEntry, over: FileTreeEntry | null) => string | null;
  readingDirectory?: string | null;
  onDropAbandon?: () => void;
};

export type SidebarFilesTreeProps = {
  visible?: boolean;
  root?: string;
  panelDirectory?: string;
  draftSpace?: DraftSpaceTarget | null;
  runtimeKey?: string;
  files?: SidebarFiles;
  isBrowserClient?: boolean;
  showGitignored?: boolean;
  setShowGitignored?: (value: boolean) => void;
  isForeignDisk?: boolean;
  listingOf?: (scope: SidebarFileScope) => Listing;
  nameSearch?: NameSearch;
  contentSearch?: FileContentSearchState;
  opening?: Opening;
  marks?: Marks;
  dialogs?: Dialogs;
  upload?: Upload;
  dragDrop?: DragDrop;
  expandedPaths?: readonly string[];
  selectedPath?: string | null;
  onToggleDirectory?: (path: string) => void;
  onCollapseAll?: (root: string) => void;
  openContextFilePaths?: ReadonlySet<string>;
  dropTargetLabel?: string;
  moveDropTargetLabel?: string;
  guestActions?: GuestActionEntry[];
  guestActionsWhere?: FileRowProps["guestActionsWhere"];
  runGuestAction?: FileRowProps["runGuestAction"];
  desktopLocalOriginActive?: boolean;
  openDesktopPath?: FileRowProps["openDesktopPath"];
  searchQuery?: string;
  onSearchQueryChange?: (query: string) => void;
  onSearchChange?: (search: { query: string; mode: FileTreeSearchMode; regex: boolean }) => void;
  testID?: string;
};

const noop = () => undefined;
const nothing = async () => undefined;
const NO_PATHS = new Set<string>();
const NO_LISTING: Listing = { childrenByDir: {}, loadErrorsByDir: {}, refreshRoot: nothing, refreshDirectory: nothing };

type OpenFailure = Parameters<Parameters<typeof createFileTreeOpening>[0]["reportFailure"]>[1];

function reportOpenFailure(path: string, failure: OpenFailure) {
  const name = path.split(/[\\/]/).filter(Boolean).pop() ?? path;
  switch (failure.reason) {
    case "too-large":
      toast.error(t("contextFileOpen.failure.tooLarge", { name }), {
        description: t("contextFileOpen.failure.tooLargeDetail", {
          count: MAX_OPEN_FILE_LINES.toLocaleString(currentIntlLocale()),
          size: formatFileSize(failure.sizeBytes),
        }),
      });
      return;
    case "too-large-size":
      toast.error(t("contextFileOpen.failure.tooLarge", { name }), {
        description: t("contextFileOpen.failure.tooLargeSize", { limit: formatFileSize(MAX_OPEN_FILE_BYTES), size: formatFileSize(failure.sizeBytes) }),
      });
      return;
    case "missing":
      toast.error(t("contextFileOpen.failure.missing", { name }));
      return;
    case "binary":
      toast.error(t("filesView.editor.cannotPreviewBinary"));
      return;
    case "unreadable":
      toast.error(t("contextFileOpen.failure.unreadable", { name }), failure.message ? { description: failure.message } : undefined);
  }
}

export function SidebarFilesTree(props: SidebarFilesTreeProps) {
  return () => {
    if (props.draftSpace?.kind === "preparing") return <SpacePreparing testID={props.testID} />;
    const panelDirectory = props.panelDirectory ?? "";
    const directory = panelContentDirectory(props.draftSpace ?? null, panelDirectory) ?? "";
    return <SidebarFilesTreeContent {...props} scope={{ directory, panelDirectory }} />;
  };
}

function SidebarFilesTreeContent(props: SidebarFilesTreeProps & { scope: SidebarFileScope }) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const files = (): SidebarFiles | undefined => props.files ?? getRegisteredRuntimeAPIs()?.files;
  const localQuery = signal("");
  const searchQuery = () => props.searchQuery ?? localQuery();
  const debouncedQuery = signal("");
  const searchMode = signal<FileTreeSearchMode>("names");
  const regexSearch = signal(false);
  effect(() => {
    void props.scope.directory;
    void props.runtimeKey;
    localQuery.set("");
    debouncedQuery.set("");
    searchMode.set("names");
    regexSearch.set(false);
  });
  effect(() => {
    const query = searchQuery();
    const timer = setTimeout(() => debouncedQuery.set(query), 200);
    cleanup(() => clearTimeout(timer));
  });
  effect(() => {
    const query = debouncedQuery();
    const mode = searchMode();
    const regex = regexSearch();
    if (props.visible !== false) props.onSearchChange?.({ query, mode, regex });
  });

  const ownOpening = createFileTreeOpening({
    scope: () => props.scope,
    files,
    mobile: () => useUIStore.getState().isMobile,
    select: (scope, { path, preview, position }) => {
      const tabs = useFilesViewTabsStore.getState();
      tabs.setSelectedPath(scope.directory, path);
      tabs.addOpenPath(scope.directory, path);
      const ui = useUIStore.getState();
      if (position) ui.openContextFileAtLine(scope.panelDirectory, path, position.line, position.column, { preview });
      else ui.openContextFile(scope.panelDirectory, path, { preview });
    },
    reportFailure: reportOpenFailure,
  });
  const opening = (): Opening => props.opening ?? ownOpening;
  const disclosure = createFileTreeDisclosure<FileTreeRow<FileNode>>({
    pathOf: (row) => (row.kind === "node" ? row.node.path : `${row.directory}/`),
  });
  const openDialog = (type: FileTreeDialogType, data: FileTreeDialogData) => props.dialogs?.handleOpenDialog(type, data);
  const moveGesture = createFileTreeMoveGesture({
    get canMove() { return props.dragDrop?.canMove ?? false; },
    onMoveDragChange: (source) => props.dragDrop?.onMoveDragChange?.(source),
    onMoveDrop: (source, target) => props.dragDrop?.onMoveDrop?.(source, target),
    moveTargetFor: (source, over) => props.dragDrop?.moveTargetFor?.(source, over) ?? null,
    setMoveDropTarget: (target) => props.dragDrop?.setMoveDropTarget(target),
    mentionPath: (path) => getRelativePath(currentRoot(), path),
  });
  const sideways = createFileTreeSideways({ onScroll: () => moveGesture.treeScrolled() });
  const searchInputRef: FileTreeSearchFieldProps["inputRef"] = { current: null };
  const handleRevealPath = (path: string) => {
    void files()?.revealPath?.(path).catch(() => toast.error(t("sidebarFilesTree.toast.revealFailed")));
  };
  // The header, the dialogs and each row are made once: remade on a query, listing or drag change,
  // the search field or the row in use lost the focus, and the next key went nowhere.
  const currentRoot = () => props.root ?? props.scope.directory;
  const canUploadNow = () => props.upload?.canUpload ?? false;
  const isUploadingNow = () => (props.upload?.uploadingDirectory ?? null) !== null || (props.dragDrop?.readingDirectory ?? null) !== null;
  const canSearchContentsNow = () => Boolean(files()?.searchContents);
  const header = (
    <View testID={part("header")} class="h-9 shrink-0 flex-row items-center gap-1 px-2">
      <FileTreeSearchField
        testID={part("search")}
        inputRef={searchInputRef}
        canSearchContents={canSearchContentsNow()}
        contentSearchActive={canSearchContentsNow() && searchMode() === "contents"}
        searchMode={searchMode()}
        onSearchModeChange={searchMode.set}
        regexSearch={regexSearch()}
        onToggleRegex={() => regexSearch.set(!regexSearch())}
        searchQuery={searchQuery()}
        onSearchQueryChange={(query: string) => (props.onSearchQueryChange ?? localQuery.set)(query)}
      />
      <FileTreeToolbar
        testID={part("toolbar")}
        root={currentRoot()}
        currentDirectory={props.scope.directory}
        canCreateFile={Boolean(files()?.writeFile)}
        canCreateFolder={Boolean(files()?.createDirectory)}
        canUpload={canUploadNow()}
        isUploading={isUploadingNow()}
        showGitignored={props.showGitignored ?? false}
        onOpenDialog={openDialog}
        onPickFiles={(directory: string) => (props.upload?.pickFiles ?? noop)(directory)}
        setFilesViewShowGitignored={props.setShowGitignored}
        onRefresh={() => void (props.listingOf?.(props.scope) ?? NO_LISTING).refreshRoot()}
        onCollapseAll={() => {
          const root = currentRoot();
          if (root) props.onCollapseAll?.(root);
        }}
      />
    </View>
  );
  const dialogsView = (
    <>
      {() => props.upload?.uploadElements ?? null}
      <FileTreeCrudDialog
        testID={part("dialog")}
        activeDialog={props.dialogs?.activeDialog ?? null}
        dialogData={props.dialogs?.dialogData ?? null}
        inputValue={props.dialogs?.dialogInputValue ?? ""}
        isSubmitting={props.dialogs?.isDialogSubmitting ?? false}
        onInputChange={(value: string) => props.dialogs?.setDialogInputValue(value)}
        onSubmit={() => props.dialogs?.handleDialogSubmit()}
        onClose={() => props.dialogs?.setActiveDialog(null)}
      />
      <FileTreeMoveDialog root={currentRoot()} pendingMove={props.dragDrop?.pendingMove ?? null} onCancel={() => props.dragDrop?.setPendingMove(null)} onConfirm={() => (props.dragDrop?.handleConfirmMove ?? noop)()} />
    </>
  );

  const tree = computed(() => {
    const current = currentRoot();
    const listing = props.listingOf?.(props.scope) ?? NO_LISTING;
    const drag = props.dragDrop;
    const api = files();
    const uploadingDirectory = props.upload?.uploadingDirectory ?? null;
    const errors = listing.loadErrorsByDir;
    const expanded = new Set(props.expandedPaths);
    const hasTree = Boolean(current && listing.childrenByDir[current]);
    const rootLoadError = current ? errors[current] ?? null : null;
    const isSearchActive = debouncedQuery().trim().length > 0;
    const results = props.nameSearch?.searchResults ?? [];
    const isSearching = props.nameSearch?.searching ?? false;
    const showsTree = !isSearching && !isSearchActive && results.length === 0 && !rootLoadError && hasTree && Boolean(current);
    const rows: FileTreeRow<FileNode>[] = showsTree
      ? buildFileTreeRows({ root: current, childrenByDir: listing.childrenByDir, expandedPaths: expanded, loadErrorsByDir: errors })
      : [];
    return {
      current, listing, drag, api, expanded, hasTree, rootLoadError, isSearchActive, results, isSearching, showsTree, uploadingDirectory,
      canUpload: canUploadNow(),
      isUploading: isUploadingNow(),
      dropIndicatorTarget: uploadingDirectory ?? drag?.readingDirectory ?? drag?.dropTarget ?? null,
      permissions: {
        canRename: Boolean(api?.rename),
        canCreateFile: Boolean(api?.writeFile),
        canCreateFolder: Boolean(api?.createDirectory),
        canDelete: Boolean(api?.delete),
        canReveal: Boolean(api?.revealPath) && !props.isForeignDisk,
      },
      selectedPath: props.selectedPath ?? null,
      openPaths: props.openContextFilePaths ?? NO_PATHS,
      segments: disclosure.segments(rows),
    };
  });
  const showsTree = memo(() => tree().showsTree);
  const toggleDirectory = (path: string) => {
    const toggle = props.onToggleDirectory;
    if (toggle) disclosure.toggle(path, tree().expanded.has(path), () => toggle(path));
  };
  const openFile: OpenFile = (node, options) => opening().openFile(props.scope, node, options);
  const openMatch: OpenMatch = (match, options) => opening().openMatch(props.scope, match, options);
  const contentSearchActive = () => canSearchContentsNow() && searchMode() === "contents";
  const canDropOnRoot = () => tree().canUpload && !tree().isUploading && Boolean(tree().current);

  function TreeRow(rowProps: { row: FileTreeRow<FileNode> }): JSX.Element {
    const first = untracked(() => rowProps.row);
    if (first.kind === "error") {
      const error = () => (rowProps.row.kind === "error" ? rowProps.row : first);
      return (
        <View>
          <FileTreeErrorRow depth={error().depth} message={error().message} directory={error().directory} onRefresh={(directory: string) => tree().listing.refreshDirectory(directory)} viewportWidth={sideways.paneWidth() || undefined} />
        </View>
      );
    }
    const row = () => (rowProps.row.kind === "node" ? rowProps.row : first);
    const node = () => row().node;
    const isDir = () => node().type === "directory";
    let view: ViewRef | undefined;
    const responders = moveGesture.row({ path: first.node.path, type: first.node.type }, () => view);
    return (
      <View ref={(ref: ViewRef) => { view = ref; }} class="min-w-max" {...responders}>
        <MemoizedFileRow
          testID={part(`row-${first.node.path}`)}
          node={node()}
          root={tree().current}
          isExpanded={row().isExpanded}
          isActive={tree().selectedPath === node().path}
          isBrowserClient={props.isBrowserClient ?? false}
          depth={row().depth}
          isOpen={!isDir() && tree().openPaths.has(node().path)}
          status={isDir() ? undefined : props.marks?.getFileStatus(node().path)}
          badge={isDir() ? props.marks?.getFolderBadge(node().path) : undefined}
          isDropTarget={isDir() && (tree().dropIndicatorTarget === node().path || tree().drag?.moveDropTarget === node().path)}
          isDragSource={tree().drag?.moveDragPath === node().path}
          canUpload={tree().canUpload && !tree().isUploading}
          canMove={tree().drag?.canMove ?? false}
          permissions={tree().permissions}
          downloadFile={tree().api?.downloadFile}
          onSelect={openFile}
          onToggle={toggleDirectory}
          onRevealPath={handleRevealPath}
          onOpenDialog={openDialog}
          onPickFiles={props.upload?.pickFiles ?? noop}
          onSetDropTarget={tree().drag?.setDropTarget ?? noop}
          onDropFiles={tree().drag?.onDropFiles ?? noop}
          onDropStart={tree().drag?.onDropStart}
          onMoveDragChange={tree().drag?.onMoveDragChange ?? noop}
          onSetMoveDropTarget={tree().drag?.setMoveDropTarget ?? noop}
          onMoveDrop={tree().drag?.onMoveDrop ?? noop}
          guestActions={props.guestActions ?? []}
          guestActionsWhere={props.guestActionsWhere}
          runGuestAction={props.runGuestAction}
          desktopLocalOriginActive={props.desktopLocalOriginActive}
          openDesktopPath={props.openDesktopPath}
        />
      </View>
    );
  }
  const rowKey = (row: FileTreeRow<FileNode>) => (row.kind === "node" ? `${row.node.type}:${row.node.path}` : `error:${row.directory}`);
  const treeRows = (rows: () => readonly FileTreeRow<FileNode>[]) => <Each of={rows()} key={rowKey}>{(row) => <TreeRow row={row()} />}</Each>;
  function TreeSegment(segmentProps: { segment: FileTreeDisclosureSegment<FileTreeRow<FileNode>> }): JSX.Element {
    const first = untracked(() => segmentProps.segment);
    if (first.kind === "row") return <TreeRow row={segmentProps.segment.kind === "row" ? segmentProps.segment.row : first.row} />;
    return (
      <FileTreeDisclosureBlock phase={first.phase} onSettled={() => disclosure.settled(first.id)}>
        {treeRows(() => (segmentProps.segment.kind === "block" ? segmentProps.segment.rows : first.rows))}
      </FileTreeDisclosureBlock>
    );
  }

  const dropZone = fileTreeDropZone({
    onDropStart: (id, directory) => props.dragDrop?.onDropStart?.(id, directory),
    onDropFiles: (directory, files) => props.dragDrop?.onDropFiles?.(directory, files),
  }, () => tree().current);
  const abandonDrop = untracked(() => props.dragDrop?.onDropAbandon);
  cleanup(() => abandonDrop?.());
  const body = (
    <View
      ref={moveGesture.treeRef}
      class="relative min-h-0 flex-1"
    >
      <FileDropZone
        class="h-full min-h-0"
        {...dropZone}
        onFileDragEnter={() => {
          if (canDropOnRoot()) tree().drag?.setDropTarget(tree().current);
        }}
        onFileDragLeave={() => tree().drag?.setDropTarget(null)}
      >
        <ScrollableOverlay
          outerClass="h-full min-h-0"
          onScroll={() => moveGesture.treeScrolled()}
          onHoveredChange={sideways.onHoveredChange}
          class={cx("px-1.5 py-1.5", (tree().dropIndicatorTarget === tree().current || tree().drag?.moveDropTarget === tree().current) && "bg-interactive-selection/10")}
        >
          <FileTreeFallbackList
            testID={part("fallback")}
            root={tree().current}
            selectedPath={tree().selectedPath}
            contentSearchActive={contentSearchActive()}
            contentSearch={props.contentSearch ?? { status: "idle" }}
            openedMatch={opening().openedMatch}
            searching={tree().isSearching}
            isSearchActive={tree().isSearchActive}
            searchResults={tree().results}
            rootLoadError={tree().rootLoadError}
            hasTree={tree().hasTree}
            onOpenMatch={openMatch}
            onOpenFile={openFile}
            onRefreshRoot={() => tree().listing.refreshRoot()}
          />
          {showsTree() ? (
            <sideways.Tree>
              <View testID={part("tree")} class="relative">
                <Each of={tree().segments} key={(segment) => (segment.kind === "row" ? rowKey(segment.row) : `block:${segment.id}`)}>
                  {(segment) => <TreeSegment segment={segment()} />}
                </Each>
              </View>
            </sideways.Tree>
          ) : null}
        </ScrollableOverlay>
        <sideways.Bar />
      </FileDropZone>
      <FileTreeDropIndicator
        uploadTarget={tree().dropIndicatorTarget}
        isUploading={tree().isUploading}
        uploadTargetLabel={props.dropTargetLabel ?? ""}
        moveTarget={tree().drag?.moveDropTarget ?? null}
        moveTargetLabel={props.moveDropTargetLabel ?? ""}
      />
    </View>
  );

  return (
    <View testID={props.testID} class="h-full min-h-0 flex-col overflow-hidden">
      {header}
      {body}
      {dialogsView}
    </View>
  );
}

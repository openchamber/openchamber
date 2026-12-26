import { effect, platform, signal, Text, untracked, View } from "nsh";

import { getDropTargetLabel, normalizePath } from "@/components/layout/sidebarFilesTree/treePaths";
import { moveWorkspacePath } from "@/components/views/files/moveWorkspacePath";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { FilesAPI } from "@/lib/api/files-api";
import { isDesktopLocalOriginActive, openDesktopPath } from "@/lib/desktop";
import { guestActionsWhere } from "@/lib/guests/actions";
import { runGuestAction } from "@/lib/guests/run-action";
import { setFilesViewShowGitignored } from "@/lib/filesViewShowGitignored";
import { traitsOf } from "@/lib/locations/traits";
import { isSameUpstream } from "@/lib/locations/location";
import { getRelativeFilePath } from "@/lib/path-utils";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { getZoneView, resolveZoneActiveTab, zoneOfMode } from "@/lib/workspace/zones";
import type { ContextPanelTab } from "@/stores/ui/types";
import { useFilesViewTabsStore } from "@/stores/useFilesViewTabsStore";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";

import { t } from "../../lib/i18n";
import { useRightSlotStore } from "../../ported/components/layout/rightSlot";
import { withLocalReveal } from "../../sources/server-locality";
import { memo, select, snapshot, track } from "../../state/bind";
import { cx } from "../../ui/class-names";
import { EditorTreeColumn } from "../../ui/editor-tree-column";
import { createFileTreeDrop } from "../../ui/file-tree-drop";
import { FilesView } from "../../ui/files-view";
import { FolderGonePane } from "../../ui/folder-gone-pane";
import { Icon } from "../../ui/icon";
import { SidebarFilesTree } from "../../ui/sidebar-files-tree";
import { SpacePreparing } from "../../ui/space-preparing";
import type { SidebarFiles } from "../../ui/sidebar-files-tree";
import type { FileTreeSearchMode } from "../../ui/file-tree-search-field";
import { toast } from "../../ui/toast";
import { useFileTreeUpload } from "../../ui/use-file-tree-upload";
import { useFileCanvasState } from "../../ui/use-file-canvas";
import { createFileContentSearch } from "./content-search";
import { createFilesViewBindings } from "./files-view-bindings";
import { createFileTreeListing } from "./listing";
import { createPanelSpace } from "./panel-space";
import { createFileTreeState } from "./tree-state";
import { typography } from "../../ui/typography";
import { PageRoot } from "../../web/page/page-root";

export type FilesScreenFiles = SidebarFiles & Pick<FilesAPI, "listDirectory"> & Partial<Pick<FilesAPI, "uploadFile">>;

type FileTreeSearch = { query: string; mode: FileTreeSearchMode; regex: boolean };
const EMPTY_SEARCH: FileTreeSearch = { query: "", mode: "names", regex: false };

export type FilesScreenProps = {
  directory?: string | null;
  files?: FilesScreenFiles;
  inContextWindow?: boolean;
  testID?: string;
};

const EMPTY_TABS: readonly ContextPanelTab[] = [];
const touchOnly = platform.os === "ios" || platform.os === "android";

export function FilesScreen(props: FilesScreenProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const files = (): FilesScreenFiles | undefined => props.files ?? withLocalReveal(getRegisteredRuntimeAPIs()?.files);
  const panelDirectory = () => props.directory ?? "";
  const directoryKey = memo(() => normalizeContextPanelDirectoryKey(panelDirectory()));
  const space = createPanelSpace(panelDirectory);
  const contentDirectory = memo(() => space().contentDirectory);
  const root = memo(() => normalizePath(contentDirectory().trim()));

  const panel = memo(() => {
    const key = directoryKey();
    return key ? track(useUIStore).contextPanelByDirectory[key] : undefined;
  });
  const placement = select(useUIStore, (state) => state.contextSurfaceZones);
  const treeVisible = select(useUIStore, (state) => state.contextEditorTreeVisible);
  const editorVisible = select(useUIStore, (state) => state.contextEditorVisible);
  const treeSide = select(useUIStore, (state) => state.fileTreeSide);
  const chatCovered = select(useRightSlotStore, (state) => state.chatCovered);

  const tabs = () => panel()?.tabs ?? EMPTY_TABS;
  const zone = () => zoneOfMode(placement(), "file");
  const activeTab = memo(() => {
    const state = panel();
    return state ? resolveZoneActiveTab(state, placement(), zone()) : null;
  });
  const zoneOpen = () => {
    const state = panel();
    return Boolean(state && activeTab() && getZoneView(state, zone()).isOpen) && !(zone() === "bottom" && !props.inContextWindow && chatCovered());
  };
  const fileActive = () => activeTab()?.mode === "file";
  effect(() => {
    const tab = activeTab();
    const directory = contentDirectory();
    if (!directory || tab?.mode !== "file" || !tab.targetPath) return;
    const target = tab.targetPath;
    const draft = Boolean(space().draftSpace);
    untracked(() => useFilesViewTabsStore.getState().setSelectedPath(
      normalizeContextPanelDirectoryKey(directory), target, { allowOutsideRoot: !draft && isSameUpstream(target, directory) },
    ));
  });
  const hasEditorFile = memo(() => tabs().some((tab) => tab.mode === "file" && Boolean(tab.targetPath)));
  const editorColumn = memo(() => hasEditorFile() || !treeVisible());
  const showsEditor = () => hasEditorFile() && (editorVisible() || !treeVisible());
  const spaceBlocked = memo(() => space().preparing || space().folderGone);
  const treeShown = () => treeVisible() && zoneOpen() && fileActive() && !spaceBlocked();

  const openContextFilePaths = memo(() => new Set(tabs().flatMap((tab) => (
    tab.mode === "file" && tab.targetPath ? [normalizePath(tab.targetPath)] : []
  ))));

  const search = signal(EMPTY_SEARCH);
  const updateSearch = (next: FileTreeSearch) => {
    // The tree owns its controls; the search hooks only need a mode or regex with a query.
    const effective = next.query.trim() ? next : EMPTY_SEARCH;
    const current = untracked(search);
    if (current.query === effective.query && current.mode === effective.mode && current.regex === effective.regex) return;
    search.set(effective);
  };
  const tree = createFileTreeState({
    root,
    panelRoot: () => normalizePath(panelDirectory().trim()),
    refreshDirectory: (directory) => listing.refreshDirectory(directory),
    directory: contentDirectory,
    visible: treeShown,
    query: () => search().query,
    contentSearchActive: () => Boolean(files()?.searchContents) && search().mode === "contents",
    onChanges: (directories) => listing.applyChanges(directories),
  });
  const showHidden = memo(() => tree().showHidden);
  const showGitignored = memo(() => tree().showGitignored);
  const expandedPaths = memo(() => tree().expandedPaths);

  const listing = createFileTreeListing({
    root,
    visible: treeShown,
    files,
    showHidden,
    showGitignored,
    expandedPaths,
  });

  const contentSearch = createFileContentSearch({
    searchContents: () => files()?.searchContents,
    directory: contentDirectory,
    query: () => search().query,
    regex: () => search().regex,
    includeHidden: showHidden,
    respectGitignore: () => !showGitignored(),
    active: () => treeShown() && search().mode === "contents",
  });

  const upload = useFileTreeUpload({
    get root() { return root(); },
    refreshDirectory: listing.refreshDirectory,
    get uploadFile() { return files()?.uploadFile; },
    testID: id("upload"),
  });

  const drop = createFileTreeDrop({
    scope: () => ({ directory: root(), panelDirectory: panelDirectory() }),
    canUpload: () => upload.canUpload,
    isUploading: () => upload.uploadingDirectory !== null,
    hasTouchOnlyPointer: () => touchOnly,
    confirmMove: () => snapshot(useUIStore).confirmFileTreeMove,
    movePath: async (scope, from, to) => {
      const runtimeFiles = getRegisteredRuntimeAPIs()?.files;
      if (!runtimeFiles) return "failed";
      return moveWorkspacePath(runtimeFiles, { tabs: normalizePath(scope.panelDirectory.trim()), files: scope.directory }, from, to);
    },
    uploadFiles: upload.uploadFiles,
    expandPath: (directory, path) => useFilesViewTabsStore.getState().expandPath(directory, path),
    refreshDirectory: listing.refreshDirectory,
    reportMoveFailure: (result, to, directory) => {
      if (result === "conflict") {
        const name = to.slice(to.lastIndexOf("/") + 1);
        const folder = getRelativeFilePath(directory, root()) || directory;
        toast.error(t("sidebarFilesTree.toast.nameTaken", { name, folder }));
      } else {
        toast.error(t("sidebarFilesTree.toast.operationFailed"));
      }
    },
  });

  const dropLabel = (target: string | null) => (target ? getDropTargetLabel(root(), target) : "");

  const closeFile = (path: string) => {
    const key = directoryKey();
    if (key) snapshot(useUIStore).closeContextFile(key, path);
  };

  return (
    <PageRoot surface="files">{() => (
      <View testID={props.testID} class={cx("absolute inset-0", treeSide() === "left" ? "flex-row-reverse" : "flex-row")}>
        {spaceBlocked() ? (
          <View class="h-full min-w-0 flex-1">
            {space().folderGone ? <FolderGonePane testID={id("folder-gone")} {...space().gone} /> : <SpacePreparing testID={id("space-preparing")} />}
          </View>
        ) : (
          <>
            {editorColumn() ? (
              <View class={cx("h-full min-w-0 flex-1", hasEditorFile() && !showsEditor() && "hidden")}>
                {hasEditorFile() ? (
                  <BoundEditor testID={id("editor")} directory={panelDirectory()} visible={zoneOpen() && fileActive() && showsEditor()} onCloseFile={closeFile} />
                ) : (
                  <View testID={id("editor-empty")} class="h-full items-center justify-center gap-3 p-6">
                    <Icon name="file-code" class="h-12 w-12 text-muted-foreground/50" />
                    <Text class={`text-center ${typography("ui-header")} text-foreground`}>{t("contextPanel.editorEmpty.title")}</Text>
                    <Text class={`max-w-sm text-center ${typography("micro")} text-muted-foreground`}>{t("contextPanel.editorEmpty.description")}</Text>
                  </View>
                )}
              </View>
            ) : null}
            <EditorTreeColumn visible={treeVisible()} fill={!showsEditor()} stretch={zone() === "bottom"} side={treeSide()}>
              <SidebarFilesTree
                testID={id("tree")}
                visible={treeShown()}
                root={root()}
                panelDirectory={panelDirectory()}
                draftSpace={space().draftSpace}
                runtimeKey={getRuntimeKey()}
                files={files()}
                showGitignored={showGitignored()}
                setShowGitignored={(value) => setFilesViewShowGitignored(value)}
                expandedPaths={expandedPaths()}
                dialogs={tree().dialogs}
                nameSearch={tree().nameSearch}
                marks={tree().marks}
                isBrowserClient={tree().isBrowserClient}
                isForeignDisk={traitsOf(root()).foreignDisk}
                desktopLocalOriginActive={isDesktopLocalOriginActive()}
                openDesktopPath={(path) => openDesktopPath(path)}
                guestActions={tree().guestActions}
                guestActionsWhere={guestActionsWhere}
                runGuestAction={(entry, request) => void runGuestAction(entry, request, tree().t)}
                dropTargetLabel={dropLabel(upload.uploadingDirectory ?? drop.readingDirectory ?? drop.dropTarget)}
                moveDropTargetLabel={dropLabel(drop.moveDropTarget)}
                selectedPath={tree().selectedPath}
                onToggleDirectory={(path) => {
                  const current = root();
                  if (current) useFilesViewTabsStore.getState().toggleExpandedPath(current, normalizePath(path));
                }}
                onCollapseAll={(current) => useFilesViewTabsStore.getState().collapseAllExpandedPaths(current)}
                listingOf={() => listing}
                upload={upload}
                dragDrop={drop}
                openContextFilePaths={openContextFilePaths()}
                contentSearch={contentSearch()}
                onSearchChange={updateSearch}
              />
            </EditorTreeColumn>
          </>
        )}
      </View>
    )}</PageRoot>
  );
}

export function BoundEditor(props: { directory: string; visible: boolean; onCloseFile: (path: string) => void; testID?: string }) {
  const canvasState = useFileCanvasState();
  const view = createFilesViewBindings({
    canvasState,
    directory: () => props.directory,
    visible: () => props.visible,
    onCloseFile: (path) => props.onCloseFile(path),
  });
  return (
    <FilesView
      testID={props.testID}
      visible={props.visible}
      onCloseFile={props.onCloseFile}
      isMobile={view.isMobile()}
      showMobilePageContent={view.showMobilePageContent()}
      canvasState={canvasState}
      bindings={view.bindings()}
    />
  );
}

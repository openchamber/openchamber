import { Text, View } from "nsh";
import type { InputRef, JSX, ViewRef } from "nsh";
import { Input as NativeInput } from "nsh/base";

import type { FileNode } from "@/components/views/files/view/fileViewTypes";
import type { useFileDirectory } from "@/components/views/files/view/useFileDirectory";
import type { useFileOpening } from "@/components/views/files/view/useFileOpening";
import type { useFileOperations } from "@/components/views/files/view/useFileOperations";
import type { useFileScope } from "@/components/views/files/view/useFileScope";
import type { useFileSearch } from "@/components/views/files/view/useFileSearch";
import type { useFileTabs } from "@/components/views/files/view/useFileTabs";
import type { useFileUploads } from "@/components/views/files/view/useFileUploads";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { createFileTreeSideways } from "./file-tree-sideways";
import { FileTypeIcon } from "./file-type-icon";
import { GitignoredToggleButton } from "./gitignored-toggle-button";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { FIELD_SURFACE, FieldEdges } from "./input/input";
import { rowTooltip } from "./row-tooltip";
import { ScrollableOverlay } from "./scrollable-overlay";
import { startCutPath } from "./start-cut-path";
import { TooltipView } from "./tooltip";

export type RenderFileTreePanelProps = {
  fileDirectory: Pick<ReturnType<typeof useFileDirectory>, "childrenByDir" | "loadErrorsByDir" | "refreshRoot">;
  fileOpening: Pick<ReturnType<typeof useFileOpening>, "handleSelectFile">;
  fileTreeRendering: { renderTree: (path: string, depth: number) => JSX.Element; treeListRef?: (ref: ViewRef) => void };
  operations: Pick<ReturnType<typeof useFileOperations>, "handleOpenDialog">;
  scope: Pick<ReturnType<typeof useFileScope>, "currentDirectory" | "treeEnabled"> & { root: string | null };
  search: Pick<ReturnType<typeof useFileSearch>, "debouncedSearchQuery" | "searchQuery" | "searchResults" | "searching"> & {
    setSearchQuery: (query: string) => void;
    searchInputRef?: (ref: InputRef) => void;
  };
  tabs: Pick<ReturnType<typeof useFileTabs>, "selectedFile">;
  uploads: Pick<ReturnType<typeof useFileUploads>, "canUpload" | "isUploading" | "pickFiles">;
  showGitignored?: boolean;
  setShowGitignored?: (show: boolean) => void;
  memoryKey?: string | null;
  memoryReady?: boolean;
  t?: typeof t;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px]";
const FOCUS = "focus-visible:ring-2 focus-visible:ring-ring";

function TreeAction(props: { label: string; icon: IconName; spinning?: boolean; disabled?: boolean; onPress: () => void; testID?: string }) {
  return (
    <TooltipView tooltip={rowTooltip(<Text>{props.label}</Text>, { side: "bottom" })}>
      <Button
        variant="ghost"
        size="xs"
        testID={props.testID}
        accessibilityLabel={props.label}
        disabled={props.disabled}
        onPress={props.onPress}
        class={`size-8 px-0 text-muted-foreground hover:bg-transparent hover:text-foreground ${FOCUS}`}
      >
        <Icon name={props.icon} class={`size-4 ${props.spinning ? "animate-spin" : ""}`} />
      </Button>
    </TooltipView>
  );
}

function FileSearchField(props: Pick<RenderFileTreePanelProps, "search" | "t"> & { testID: (part: string) => string | undefined }) {
  let input: InputRef | undefined;
  const tr = props.t ?? t;
  const clearLabel = tr("filesView.tree.search.clearAria");
  const placeholder = tr("filesView.tree.search.placeholder");
  return (
    <View class={`${FIELD_SURFACE} h-8 min-w-0 flex-1 flex-row items-center`}>
      <FieldEdges radius={7} />
      <NativeInput
        ref={(node) => {
          input = node;
          props.search.searchInputRef?.(node);
        }}
        testID={props.testID("search")}
        accessibilityLabel={placeholder}
        value={props.search.searchQuery}
        placeholder={placeholder}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        onChange={({ value }) => props.search.setSearchQuery(value)}
        submitBehavior="submit"
        class={`h-8 min-w-0 flex-1 bg-transparent ps-8 pe-8 text-foreground placeholder:text-muted-foreground ${META}`}
      />
      <View style={{ pointerEvents: "none" }} class="absolute start-2.5 top-[0.5625rem] text-muted-foreground">
        <Icon name="search" class="size-3.5" />
      </View>
      {() => props.search.searchQuery.trim().length > 0 ? (
        <TooltipView
          testID={props.testID("clear")}
          role="button"
          accessibilityLabel={clearLabel}
          tooltip={rowTooltip(<Text>{clearLabel}</Text>, { side: "bottom" })}
          class={`absolute end-2 top-2 size-4 items-center justify-center text-muted-foreground hover:text-foreground ${FOCUS}`}
          onPress={() => {
            props.search.setSearchQuery("");
            input?.focus();
          }}
        >
          <Icon name="close" class="size-4" />
        </TooltipView>
      ) : null}
    </View>
  );
}

function SearchResult(props: { node: FileNode; active: boolean; onPress: () => void; testID?: string }) {
  return (
    <View web={{ element: "li" }}>
      <View
        role="button"
        testID={props.testID}
        onPress={props.onPress}
        class={`w-full flex-row items-center gap-1.5 rounded-md px-2 py-1 ${FOCUS} ${props.active
          ? "bg-interactive-selection text-interactive-selection-foreground"
          : "text-foreground/90 transition-colors hover:bg-interactive-hover hover:text-foreground"}`}
      >
        <FileTypeIcon filePath={props.node.path} extension={props.node.extension} class="size-3.5" />
        <View class="min-w-0 flex-1" tooltip={rowTooltip(<Text>{props.node.path}</Text>)}>
          <Text class={META} style={{ numberOfLines: 1, ...startCutPath() }}>
            {props.node.relativePath ?? props.node.path}
          </Text>
        </View>
      </View>
    </View>
  );
}

function FileTreePanel(props: RenderFileTreePanelProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const tr = props.t ?? t;
  const refresh = () => { void props.fileDirectory.refreshRoot(); };
  const sideways = createFileTreeSideways();
  const open = (dialog: "createFile" | "createFolder") =>
    props.operations.handleOpenDialog(dialog, { path: props.scope.currentDirectory, type: "directory" });
  const content = () => {
    const { debouncedSearchQuery, searching, searchResults } = props.search;
    const { root } = props.scope;
    const hasTree = Boolean(root && props.fileDirectory.childrenByDir[root]);
    const loadError = root ? props.fileDirectory.loadErrorsByDir[root] : null;
    const searchActive = debouncedSearchQuery.trim().length > 0;
    const showsTree = hasTree && !searching && !searchActive && searchResults.length === 0 && !loadError;
    const list = (
      <View role="list" web={{ element: "ul" }} testID={id("list")} ref={props.fileTreeRendering.treeListRef} class={`relative ${showsTree ? "min-w-full" : "w-full"}`}>
        {searching ? (
          <View web={{ element: "li" }} testID={id("searching")} class="flex-row items-center gap-1.5 px-2 py-1 text-muted-foreground">
            <Icon name="loader-4" class="size-4 animate-spin" />
            <Text class={META}>{tr("filesView.tree.search.searching")}</Text>
          </View>
        ) : searchActive && searchResults.length === 0 ? (
          <Text web={{ element: "li" }} testID={id("empty")} class={`px-2 py-1 text-muted-foreground ${META}`}>{tr("mobile.files.search.empty")}</Text>
        ) : searchResults.length > 0 ? (
          searchResults.map((node, index) => (
            <SearchResult
              node={node}
              active={props.tabs.selectedFile?.path === node.path}
              onPress={() => { void props.fileOpening.handleSelectFile(node); }}
              testID={id(`result-${index}`)}
            />
          ))
        ) : loadError ? (
          <View web={{ element: "li" }} testID={id("error")} class="items-start gap-2 px-2 py-1">
            <Text class={`text-status-error ${META}`}>{loadError}</Text>
            <TooltipView tooltip={rowTooltip(<Text>{tr("contextTooltips.files.retryFileList")}</Text>)}>
              <Button variant="outline" size="xs" testID={id("retry")} onPress={refresh} class={`gap-1.5 ${FOCUS}`}>
                <Icon name="refresh" class="size-3.5" />
                <Text>{tr("filesView.tree.actions.refreshTitle")}</Text>
              </Button>
            </TooltipView>
          </View>
        ) : hasTree && root ? props.fileTreeRendering.renderTree(root, 0) : (
          <Text web={{ element: "li" }} testID={id("loading")} class={`px-2 py-1 text-muted-foreground ${META}`}>{tr("filesView.state.loading")}</Text>
        )}
      </View>
    );
    return showsTree ? <sideways.Tree>{list}</sideways.Tree> : list;
  };
  return () => props.scope.treeEnabled ? (
    <View testID={props.testID} web={{ element: "section" }} class="h-full min-h-0 w-full overflow-hidden bg-background">
      <View class="flex-row items-center gap-2 px-3 py-2">
        <FileSearchField search={props.search} t={props.t} testID={id} />
        <TreeAction testID={id("new-file")} label={tr("filesView.tree.actions.newFileTitle")} icon="file-add" onPress={() => open("createFile")} />
        <TreeAction testID={id("new-folder")} label={tr("filesView.tree.actions.newFolderTitle")} icon="folder-add" onPress={() => open("createFolder")} />
        {props.uploads.canUpload ? (
          <TreeAction
            testID={id("upload")}
            label={tr("sidebarFilesTree.actions.uploadFilesTitle")}
            icon={props.uploads.isUploading ? "loader-4" : "upload-2"}
            spinning={props.uploads.isUploading}
            disabled={!props.scope.root || props.uploads.isUploading}
            onPress={() => {
              const { root } = props.scope;
              if (root && !props.uploads.isUploading) props.uploads.pickFiles(root);
            }}
          />
        ) : null}
        <GitignoredToggleButton
          testID={id("gitignored")}
          className="size-8"
          iconClassName="size-4"
          showGitignored={props.showGitignored}
          onShowGitignoredChange={props.setShowGitignored}
        />
        <TreeAction testID={id("refresh")} label={tr("filesView.tree.actions.refreshTitle")} icon="refresh" onPress={refresh} />
      </View>
      <View class="relative min-h-0 flex-1">
        <ScrollableOverlay memoryKey={props.memoryKey} memoryReady={props.memoryReady} outerClass="min-h-0 flex-1" contentClass="px-3 py-2" onHoveredChange={sideways.onHoveredChange}>
          {content}
        </ScrollableOverlay>
        <sideways.Bar />
      </View>
    </View>
  ) : null;
}

export function renderFileTreePanel(props: RenderFileTreePanelProps): JSX.Element {
  return <FileTreePanel {...props} />;
}

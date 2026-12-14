import { Text, View } from "nsh";

import type { FileNode } from "@/components/layout/sidebarFilesTree/fileNode";
import { fileTreeRowStateClassName } from "@/components/views/files/fileTreeRow";
import { fileContentMatchKey, type useFileContentSearch } from "@/components/views/files/useFileContentSearch";
import type { FileContentSearchMatch } from "@/lib/api/types";

import { direction, getInlineStartSide, t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { FileContentSearchResults } from "./file-content-search-results";
import { FileTypeIcon } from "./file-type-icon";
import { Icon } from "./icon";
import { Tooltip } from "./tooltip";


const DOUBLE_PRESS_MS = 400;
const META = "text-[12.5px] leading-[18px]";

/* A result label lines up with the rows around it at the interface's start
   edge, and a path too long for the row keeps its name end: "start" alone
   would follow the path's own direction and trim the name. */
const labelStyle = () => ({
  writingDirection: "auto" as const,
  textOverflow: "ellipsis-start" as const,
  textAlign: getInlineStartSide(direction()),
});

const nshClasses = (classes: string) => classes.split(" ").filter((token) => !token.includes("[--")).join(" ");

export type FileTreeFallbackListProps = {
  root: string;
  selectedPath: string | null;
  contentSearchActive: boolean;
  contentSearch: ReturnType<typeof useFileContentSearch>;
  openedMatch: { path: string; key: string } | null;
  searching: boolean;
  isSearchActive: boolean;
  searchResults: FileNode[];
  rootLoadError: string | null | undefined;
  hasTree: boolean;
  onOpenMatch: (match: FileContentSearchMatch, options?: { pin?: boolean }) => Promise<void>;
  onOpenFile: (node: FileNode, options?: { pin?: boolean }) => Promise<void>;
  onRefreshRoot: () => Promise<void>;
  testID?: string;
};

export function FileTreeFallbackList(props: FileTreeFallbackListProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  let lastPress: { path: string; at: number } | null = null;
  const press = (node: FileNode) => {
    const now = Date.now();
    const twice = lastPress?.path === node.path && now - lastPress.at < DOUBLE_PRESS_MS;
    lastPress = twice ? null : { path: node.path, at: now };
    void props.onOpenFile(node);
    if (twice) void props.onOpenFile(node, { pin: true });
  };

  const body = () => {
    if (props.contentSearchActive && props.contentSearch.status !== "idle") {
      return (
        <FileContentSearchResults
          testID={id("content")}
          state={props.contentSearch}
          activeMatchKey={props.openedMatch && props.openedMatch.path === props.selectedPath ? props.openedMatch.key : null}
          fileContentMatchKey={fileContentMatchKey}
          onOpen={props.onOpenMatch}
        />
      );
    }
    if (props.searching) {
      return (
        <View testID={id("searching")} class="flex-row items-center gap-1.5 px-2 py-1">
          <Icon name="loader-4" class="h-4 w-4 animate-spin text-muted-foreground" />
          <Text class={`${META} text-muted-foreground`}>{t("sidebarFilesTree.state.searching")}</Text>
        </View>
      );
    }
    if (props.isSearchActive && props.searchResults.length === 0) {
      return <Text testID={id("empty")} class={`px-2 py-1 ${META} text-muted-foreground`}>{t("mobile.files.search.empty")}</Text>;
    }
    if (props.searchResults.length > 0) {
      return props.searchResults.map((node, index) => {
        const isActive = props.selectedPath === node.path;
        return (
          <View
            testID={id(`result-${index}`)}
            role="button"
            accessibilityLabel={node.relativePath ?? node.path}
            accessibilityState={{ selected: isActive }}
            tooltip={<Text>{node.path}</Text>}
            class={cx("w-full flex-row items-center gap-1.5 rounded-md px-2 py-1 transition-colors", nshClasses(fileTreeRowStateClassName(isActive)))}
            onPress={() => press(node)}
          >
            <FileTypeIcon filePath={node.path} extension={node.extension} class="size-3.5" />
            <Text class={`min-w-0 flex-1 truncate ${META}`} style={labelStyle()}>
              {`‎${node.relativePath ?? node.path}‎`}
            </Text>
          </View>
        );
      });
    }
    if (props.rootLoadError) {
      return (
        <View testID={id("error")} class="flex-col gap-2 px-2 py-1">
          <Text class={`${META} text-muted-foreground`}>{props.rootLoadError}</Text>
          <Tooltip content={<Text>{t("contextTooltips.files.retryFileList")}</Text>} sideOffset={6} triggerClass="self-start">
            <Button testID={id("refresh")} variant="outline" size="xs" class="w-fit gap-1.5" onPress={() => void props.onRefreshRoot()}>
              <Icon name="refresh" class="h-3.5 w-3.5" />
              <Text>{t("sidebarFilesTree.actions.refreshTitle")}</Text>
            </Button>
          </Tooltip>
        </View>
      );
    }
    if (props.hasTree && props.root) return null;
    return <Text testID={id("loading")} class={`px-2 py-1 ${META} text-muted-foreground`}>{t("sidebarFilesTree.state.loading")}</Text>;
  };

  return (
    <View testID={props.testID} role="list" class="flex-col">
      {body()}
    </View>
  );
}

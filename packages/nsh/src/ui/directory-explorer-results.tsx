import { Text, View, type JSX } from "nsh";

import { browseListMemory } from "@/components/session/directoryExplorerStart";

import { t } from "../lib/i18n";
import { Button } from "./button";
import type { ExplorerActions } from "./directory-explorer-actions";
import type { DirectoryExplorerDialogProps } from "./directory-explorer-dialog.types";
import type { ExplorerListing } from "./directory-explorer-listing";
import { part } from "./directory-explorer-model";
import { Icon } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Tooltip, TooltipPressable } from "./tooltip";

export function createExplorerResults(folders: ExplorerListing, actions: ExplorerActions, props: DirectoryExplorerDialogProps) {
  const {
    selectedPaths, togglePathSelection, isMobile, highlightedIndex, rowBoxes, selectionPaths, rows, canSelect, isLoading, formatPath,
    explorerRootDirectory, view, isConfirming, openCodeProjects, browseErrorReason, isLoadingSlowly, canRequestAccess, isOpeningFinder,
    browseReloadKey, shouldCreateTarget, targetPath, isOpenCodeView, isCloneMode, runtimeKey, browseDirectoryAbsolutePath,
    browseFilterQuery, showHidden, listing, viewport,
  } = folders;
  const { browseToEntry, handleQuickAdd, handleOpenInFinder } = actions;

  const renderSelectionBox = (path: string) => {
    const selected = selectedPaths().includes(path);
    return (
      <Tooltip side="top" content={<Text>{t("directoryExplorerDialog.browse.selectForAdd")}</Text>}>
        <TooltipPressable
          role="button"
          accessibilityLabel={t("directoryExplorerDialog.browse.selectForAdd")}
          accessibilityState={{ pressed: selected }}
          onPress={() => togglePathSelection(path)}
          class={`shrink-0 items-center justify-center text-muted-foreground transition-colors hover:text-foreground ${isMobile() ? "h-11 w-9 -ms-2.5" : ""}`}
        >
          {selected ? <Icon name="checkbox" class="size-4 text-primary" /> : <Icon name="checkbox-blank" class="size-4" />}
        </TooltipPressable>
      </Tooltip>
    );
  };

  const renderRow = (row: { key: string; path: string; index: number; selectable: boolean; onActivate: () => void; children: JSX.Element }) => {
    const isActive = () => row.index === highlightedIndex();
    return (
      <TooltipPressable
        testID={part(props.testID, `row-${row.index}`)}
        role="button"
        accessibilityLabel={row.key}
        focusable
        onMouseEnter={() => highlightedIndex.set(row.index)}
        onFocus={() => highlightedIndex.set(row.index)}
        onPress={row.onActivate}
        onLayout={({ bounds }) => rowBoxes.set(row.index, { y: bounds.origin.y, height: bounds.size.height })}
        class={`w-full flex-row items-center gap-2 rounded-lg px-2.5 text-start transition-colors ${isMobile() ? "min-h-11" : "h-[1.875rem]"} ${
          isActive() && !isMobile() ? "bg-interactive-selection text-interactive-selection-foreground" : ""
        }`}
      >
        {row.selectable && (isActive() || isMobile() || selectionPaths().length > 0) ? (
          renderSelectionBox(row.path)
        ) : (
          <Icon name="folder-6" class="size-4 shrink-0 text-muted-foreground" />
        )}
        {row.children}
      </TooltipPressable>
    );
  };

  const folderRows = () => (
    <View class="gap-0.5">
      {rows().map((row, index) =>
        renderRow({
          key: row.name,
          path: row.path,
          index,
          selectable: canSelect() && !row.added,
          onActivate: () => {
            if (!isLoading()) browseToEntry(row);
          },
          children: (
            <>
              <Text class={`min-w-0 flex-1 truncate text-start text-foreground ${isMobile() ? "text-[16px] leading-[23px]" : "text-[13.5px] leading-[20px]"}`}>{row.name}</Text>
              {row.linkTarget ? (
                <Tooltip
                  side="top"
                  content={<Text>{t("directoryExplorerDialog.browse.linkTarget", { path: formatPath(row.linkTarget.path, explorerRootDirectory()) })}</Text>}
                >
                  <View class="min-w-0 max-w-[40%] shrink flex-row items-center gap-1 text-muted-foreground">
                    <Icon name="arrow-right" class="size-3.5 shrink-0" />
                    <Text class="truncate text-[12.5px] leading-[18px] text-muted-foreground">{row.linkTarget.label}</Text>
                  </View>
                </Tooltip>
              ) : null}
              {row.added ? (
                <Text class={`text-muted-foreground ${isMobile() ? "text-[16px] leading-[23px]" : "text-[12.5px] leading-[18px]"}`}>{t("directoryExplorerDialog.browse.addedBadge")}</Text>
              ) : view() === "folder" && (!isMobile() || props.onProjectAdded) ? (
                <Button
                  testID={part(props.testID, `row-${index}-add`)}
                  variant="ghost"
                  size="xs"
                  onPress={() => void handleQuickAdd(row.path)}
                  disabled={isConfirming()}
                  class={`text-muted-foreground hover:text-foreground ${index !== highlightedIndex() && !isMobile() ? "opacity-0 focus-visible:opacity-100" : ""}`}
                  label={t("directoryExplorerDialog.browse.quickAdd")}
                />
              ) : null}
              <Icon name="arrow-right-s" class="size-3.5 shrink-0 text-muted-foreground" />
            </>
          ),
        }),
      )}
    </View>
  );

  const openCodeRows = () => (
    <View class="gap-0.5">
      {openCodeProjects().map((project, index) =>
        renderRow({
          key: project.name,
          path: project.path,
          index,
          selectable: true,
          onActivate: () => togglePathSelection(project.path),
          children: (
            <View class="min-w-0 flex-1 flex-row items-baseline gap-1.5">
              <Text class="min-w-0 truncate text-[13.5px] leading-[20px] text-foreground">{project.name}</Text>
              <Text class="min-w-0 truncate text-[12.5px] leading-[18px] text-muted-foreground" style={{ writingDirection: "ltr" }}>
                {formatPath(project.parent, explorerRootDirectory())}
              </Text>
            </View>
          ),
        }),
      )}
    </View>
  );

  const emptyMessage = (text: string) => (
    <View testID={part(props.testID, "empty")} class="px-4 py-10">
      <Text class="text-center text-[13.5px] leading-[20px] text-muted-foreground">{text}</Text>
    </View>
  );

  const browseBody = () => {
    const reason = browseErrorReason();
    if (isLoadingSlowly()) return emptyMessage(t("directoryExplorerDialog.browse.loading"));
    if (reason && reason !== "not-found") {
      return (
        <View testID={part(props.testID, "error")} class="flex flex-col items-center gap-3 px-4 py-10">
          <Text class="text-center text-[13.5px] leading-[20px] text-status-error">
            {reason === "os-permission" ? t("directoryExplorerDialog.browse.permissionDenied") : t("directoryExplorerDialog.browse.loadFailed")}
          </Text>
          <View class="flex-row items-center gap-2">
            {reason === "os-permission" && canRequestAccess() ? (
              <Button size="xs" onPress={() => void handleOpenInFinder()} disabled={isOpeningFinder()} label={t("directoryExplorerDialog.browse.grantAccess")} />
            ) : null}
            <Button
              testID={part(props.testID, "retry")}
              variant="outline"
              size="xs"
              onPress={() => browseReloadKey.set(browseReloadKey() + 1)}
              label={t("directoryExplorerDialog.browse.retry")}
            />
          </View>
        </View>
      );
    }
    if (rows().length > 0) return folderRows();
    if (isLoading()) return null;
    return emptyMessage(
      shouldCreateTarget() && view() === "folder"
        ? t("directoryExplorerDialog.browse.willCreate", { name: formatPath(targetPath(), explorerRootDirectory()) })
        : t("directoryExplorerDialog.browse.empty"),
    );
  };

  const listCaption = () =>
    isOpenCodeView() ? t("directoryExplorerDialog.opencode.caption") : isCloneMode() ? t("directoryExplorerDialog.clone.into") : null;

  const browseMemory = () =>
    browseListMemory({
      runtimeKey: runtimeKey(),
      openCodeView: isOpenCodeView(),
      browseDirectory: browseDirectoryAbsolutePath(),
      filter: browseFilterQuery(),
      showHidden: showHidden(),
      listedDirectory: listing().directory,
      loading: isLoading(),
      failed: Boolean(browseErrorReason()),
    });

  const resultsSection = () => (
    <>
      {listCaption() ? (
        <Text
          testID={part(props.testID, "caption")}
          class={`px-2.5 pb-1 text-[12.5px] leading-[18px] text-muted-foreground ${isMobile() ? "" : "ms-2"} ${isOpenCodeView() && !isMobile() ? "pt-3 pe-9" : ""}`}
        >
          {listCaption()}
        </Text>
      ) : null}
      <ScrollableOverlay
        frameTestID={part(props.testID, "list")}
        memoryKey={browseMemory().key}
        memoryReady={browseMemory().ready}
        outerClass="min-h-0 flex-1"
        contentClass={`pb-1 ${isMobile() ? "" : "px-2"}`}
        ref={(ref) => {
          folders.scroller = ref;
        }}
        onScroll={(event) => {
          viewport.offset = event.offset.y;
          viewport.height = event.size.height;
        }}
      >
        {isOpenCodeView() ? openCodeRows() : browseBody()}
      </ScrollableOverlay>
    </>
  );

  return { resultsSection };
}

export type ExplorerResults = ReturnType<typeof createExplorerResults>;

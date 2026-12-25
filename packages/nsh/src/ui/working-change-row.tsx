import { computed, effect, signal, Text, untracked, View } from "nsh";
import type { ViewRef } from "nsh";
import type { DiffData, FileEntry } from "@/components/views/diffView/types";
import type { HunkDiffAction } from "@/components/views/git/HunkActions";
import type { WorkingEntryFindProps } from "@/components/views/git/useWorkingDiffNavigation";
import { STAGED_ORIGIN, WORKING_ORIGIN } from "@/components/views/git/workingCommentOrigins";
import { workingFileHeaderTestId } from "@/components/views/git/workingEntry";

import { Icon } from "./icon";
import { MultiFileDiffEntry } from "./multi-file-diff-entry";
import type { MultiFileDiffEntryProps } from "./multi-file-diff-entry";
import { rowTooltip } from "./row-tooltip";
import { Tooltip } from "./tooltip";
import { TooltipPressable, TooltipView } from "./tooltip-hold";
import { t } from "../lib/i18n";
import { typography } from "./typography";

const ACTION_CLASS = "size-6 max-[1025px]:pointer-coarse:size-9 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-interactive-hover focus-visible:ring-2 focus-visible:ring-ring";
const noop = () => {};

export function StageActionButton(props: {
  symbol: "+" | "-";
  label: string;
  tooltip: string;
  onClick: () => void;
  testID?: string;
}) {
  return (
    <TooltipView closeOnLift testID={props.testID} role="button" accessibilityLabel={props.label}
      onPress={props.onClick} tooltip={rowTooltip(<Text>{props.tooltip}</Text>)} class={`${ACTION_CLASS} hover:text-foreground`}>
      <Icon name={props.symbol === "+" ? "add" : "subtract"} class="size-3.5" />
    </TooltipView>
  );
}

export type WorkingRowActions = {
  setExpanded: (groupId: string, path: string, expanded: boolean) => void;
  openInEditor: (groupId: string, path: string, diffData: DiffData | null) => void;
  toggleReviewed: (groupId: string, path: string, diffData: DiffData | null) => void;
  applyFileAction: (groupId: string, path: string) => void;
  revertFile: (groupId: string, path: string) => void;
  hunkAction: (groupId: string, action: HunkDiffAction) => void;
};

export type WorkingChangeRowProps = Partial<WorkingEntryFindProps> & Pick<MultiFileDiffEntryProps, "cachedDiff" | "readLocalDiff" | "applyHunk" | "nestedRepository" | "wholeFileComment"> & {
  groupId: string;
  staged: boolean;
  file: FileEntry;
  directory: string;
  commentLabel?: string;
  visible: boolean;
  layout: "inline" | "side-by-side";
  wrapLines: boolean;
  hideWhitespace: boolean;
  isExpanded: boolean;
  awaitsLineCounts: boolean;
  isOpeningInEditor: boolean;
  contentRevision: number;
  isReviewed: boolean;
  actionSymbol: "+" | "-";
  actionLabel: string;
  showRevert: boolean;
  isReverting: boolean;
  registerSectionRef?: (path: string, node: ViewRef | null) => void;
  observeRow?: (node: ViewRef, onNear: (near: boolean) => void) => () => void;
  initiallyNear: boolean;
  actions: WorkingRowActions;
  testID?: string;
};

export function WorkingChangeRow(props: WorkingChangeRowProps) {
  const row = signal<ViewRef | null>(null);
  const near = signal(props.initiallyNear);
  const focused = signal(false);
  const keepEntry = signal(false);
  const pressed = signal(false);
  const everExpanded = signal(props.isExpanded);
  let focusHeaderOnMount = false;
  let focusPassesToHeader = false;
  let release: ReturnType<typeof setTimeout> | undefined;
  const path = () => props.file.path;
  const live = computed(() => !pressed() && (props.isExpanded || everExpanded() || near() || focused() || keepEntry()));
  const part = (suffix: string) => props.testID ? `${props.testID}-${suffix}` : undefined;
  const headerTestID = () => workingFileHeaderTestId(props.commentLabel ?? path(), props.staged);

  effect(() => {
    if (props.isExpanded) everExpanded.set(true);
  });

  effect(() => {
    const node = row();
    if (!node) return;
    const register = props.registerSectionRef;
    const observe = props.observeRow;
    const currentPath = path();
    let active = true;
    const stop = untracked(() => {
      register?.(currentPath, node);
      return observe?.(node, (next) => { if (active) near.set(next); });
    });
    return () => {
      active = false;
      register?.(currentPath, null);
      stop?.();
    };
  });

  effect(() => () => {
    if (release !== undefined) clearTimeout(release);
  });

  const endPress = () => {
    if (release !== undefined) clearTimeout(release);
    release = setTimeout(() => { release = undefined; pressed.set(false); }, 0);
  };
  const expand = () => {
    focusHeaderOnMount = true;
    pressed.set(false);
    props.actions.setExpanded(props.groupId, path(), true);
  };
  const leaveRow = () => {
    if (!focusPassesToHeader) focused.set(false);
    focusPassesToHeader = false;
  };
  const revert = () => {
    if (!props.isReverting) props.actions.revertFile(props.groupId, path());
  };
  return (
    <View testID={props.testID} ref={(node) => row.set(node)} onFocusIn={() => focused.set(true)} onFocusOut={leaveRow}>
      {live() ? (
        <MultiFileDiffEntry
          headerTestID={headerTestID()}
          visible={props.visible} directory={props.directory} file={props.file} layout={props.layout}
          wrapLines={props.wrapLines} hideWhitespace={props.hideWhitespace} isSelected={false}
          isExpanded={props.isExpanded} isMounted={props.isExpanded && !props.awaitsLineCounts}
          onSelect={noop} onExpandedChange={(_path: string, expanded: boolean) => props.actions.setExpanded(props.groupId, path(), expanded)}
          retentionRef={(keep: boolean | null) => { if (keep !== null) keepEntry.set(keep); }}
          headerRef={(node: ViewRef | null) => {
            if (!node || !focusHeaderOnMount) return;
            focusHeaderOnMount = false;
            focusPassesToHeader = untracked(focused);
            node.focus();
          }}
          registerSectionRef={noop} showOpenInEditorAction isOpeningInEditor={props.isOpeningInEditor}
          onOpenInEditor={(filePath: string, data: DiffData | null) => props.actions.openInEditor(props.groupId, filePath, data)}
          staged={props.staged} commentOrigin={props.staged ? STAGED_ORIGIN : WORKING_ORIGIN} commentLabel={props.commentLabel}
          hunkActionsEnabled onHunkAction={(_path: string, action: HunkDiffAction) => props.actions.hunkAction(props.groupId, action)}
          contentRevision={props.contentRevision} isReviewed={props.isReviewed}
          onToggleReviewed={(filePath: string, data: DiffData | null) => props.actions.toggleReviewed(props.groupId, filePath, data)}
          registerViewerRef={props.registerViewerRef} onFindWordRequest={props.onFindWordRequest}
          onFullContextChange={props.onFullContextChange} findReveal={props.findReveal}
          cachedDiff={props.cachedDiff} readLocalDiff={props.readLocalDiff} applyHunk={props.applyHunk}
          nestedRepository={props.nestedRepository} wholeFileComment={props.wholeFileComment}
          trailingAction={
            <StageActionButton testID={part("stage")} symbol={props.actionSymbol} label={props.actionLabel}
              tooltip={t(props.actionSymbol === "+" ? "contextTooltips.git.stageFile" : "contextTooltips.git.unstageFile")}
              onClick={() => props.actions.applyFileAction(props.groupId, path())} />
          }
          extraFileActions={props.showRevert ? (
            <Tooltip side="top" sideOffset={6} content={<Text>{t("gitView.changes.revertFileConfirm")}</Text>}>
              <TooltipPressable testID={part("revert")} role="button" disabled={props.isReverting} onPress={revert}
                accessibilityLabel={t("gitView.changes.revertFileAria", { path: path() })}
                class={`${ACTION_CLASS} hover:text-status-error`}>
                <Icon name={props.isReverting ? "loader-4" : "arrow-go-back"}
                  class={props.isReverting ? "size-3.5 animate-spin" : "size-3.5"} />
              </TooltipPressable>
            </Tooltip>
          ) : null}
        />
      ) : (
        <View testID={headerTestID()} role="button" accessibilityLabel={path()} accessibilityState={{ expanded: false }}
          onFocus={() => { focusHeaderOnMount = true; }}
          onPressDown={() => {
            if (release !== undefined) clearTimeout(release);
            pressed.set(true);
          }}
          onPressUp={endPress} onPress={expand}
          class="min-h-8 w-full min-w-0 flex-row items-center gap-2 px-3 py-1.5 text-muted-foreground">
          <View class="size-5 shrink-0" accessibilityElementsHidden />
          <Text class={`min-w-0 flex-1 truncate ${typography("ui-label")}`}>{path()}</Text>
        </View>
      )}
    </View>
  );
}

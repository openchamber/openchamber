import { effect, keymap, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";
import { fileTreeRowPaddingLeft } from "@/components/views/files/fileTreeRow";
import { describeChange } from "@/components/views/git/changeStatus";
import type { GitStatus } from "@/lib/api/types";

import { direction, t, template } from "../lib/i18n";
import type { LayoutDirection } from "../lib/i18n";
import { cx } from "./class-names";
import { FileReviewedButton } from "./file-reviewed-button";
import { FileTreeChevron, FileTreeIndentGuides, FileTreePaneEnd, FileTreeRowEnd, fileTreeRowEndFill, FileTreeStatusLetter, useFileTreePane } from "./file-tree-row-parts";
import { FileTypeIcon } from "./file-type-icon";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { rowTooltip } from "./row-tooltip";
import { TooltipView } from "./tooltip-hold";

const ROW_CLASS = "group relative h-[1.625rem] flex-row items-center text-[12.5px] leading-[18px]";
const ROW_END_CLASSNAME = "justify-end pe-2";
const REVIEWED_ROW_END_CLASSNAME = "justify-end pe-1";
const GROUP_HOVER_ROW = "group-hover:bg-interactive-hover group-hover:text-foreground";

const LANE_FADE_REACH = 32;
const LANE_FADE = 24;

const paddingStart = (depth: number) => Number.parseFloat(fileTreeRowPaddingLeft(depth));
const laneFade = (layout: LayoutDirection) => `linear-gradient(${layout === "rtl" ? "to left" : "to right"}, transparent, #000 ${LANE_FADE}px)`;

type LanePlacement = { laneEndInset?: number; layoutDirection?: LayoutDirection };

export type ChangesTreeRowActions = {
  stageLabel: string;
  stageTooltip: string;
  stageIcon: "add" | "subtract";
  onStage: () => void;
  revert: { label: string; tooltip: string; onRevert: () => void; reverting: boolean } | null;
  review?: { reviewed: boolean; onToggle: () => void };
};

function LaneButton(props: { label: string; tooltip: string; onPress: () => void; disabled?: boolean; testID?: string; children: JSX.Element }) {
  return (
    <TooltipView
      closeOnLift
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: props.disabled === true }}
      disabled={props.disabled}
      onPress={props.onPress}
      tooltip={rowTooltip(props.tooltip)}
      class={`size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground disabled:opacity-50 ${FOCUS_FILL}`}
    >
      {props.children}
    </TooltipView>
  );
}

function ActionLane(props: { actions: ChangesTreeRowActions; isActive: boolean; testID?: string } & LanePlacement) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const revert = () => props.actions.revert;
  const review = () => props.actions.review;
  const inPane = untracked(useFileTreePane()) !== null;
  const lane = (
    <View
      testID={props.testID}
      class={cx(
        inPane ? "relative h-full shrink-0" : "absolute inset-y-0",
        "flex-row items-center justify-end pe-1 transition-opacity duration-150",
        review() ? "w-[5rem]" : "w-[3.125rem]",
        revert()?.reverting ? "opacity-100" : "opacity-0 group-hover:opacity-100 has-focus-visible:opacity-100",
      )}
      style={inPane ? { direction: direction() } : { end: props.laneEndInset ?? 0 }}
    >
      <View class="pointer-events-none absolute inset-0 bg-background" />
      <View
        testID={part("fade")}
        class="pointer-events-none absolute inset-y-0 end-0 rounded-e-md bg-background"
        style={{ start: -LANE_FADE_REACH, maskImage: laneFade(props.layoutDirection ?? direction()) }}
      >
        <View
          class={cx(
            "absolute inset-0 rounded-e-md",
            props.isActive ? "bg-interactive-selection" : "group-hover:bg-interactive-hover",
          )}
        />
      </View>
      <View class="flex-row items-center gap-0.5">
        <If when={revert() !== null}>
          <LaneButton
            testID={part("revert")}
            label={revert()?.label ?? ""}
            tooltip={revert()?.tooltip ?? ""}
            onPress={() => revert()?.onRevert()}
            disabled={revert()?.reverting}
          >
            <Icon name={revert()?.reverting ? "loader-4" : "arrow-go-back"} class={cx("size-3.5", revert()?.reverting && "animate-spin")} />
          </LaneButton>
        </If>
        <LaneButton testID={part("stage")} label={props.actions.stageLabel} tooltip={props.actions.stageTooltip} onPress={props.actions.onStage}>
          <Icon name={props.actions.stageIcon} class="size-3.5" />
        </LaneButton>
        <If when={review() !== undefined}>
          <FileReviewedButton reviewed={review()?.reviewed ?? false} onToggle={() => review()?.onToggle()} compact rowTooltip />
        </If>
      </View>
    </View>
  );
  return inPane ? <FileTreePaneEnd>{lane}</FileTreePaneEnd> : lane;
}

export type ChangesTreeFileRowProps = {
  file: GitStatus["files"][number];
  depth: number;
  isSelected: boolean;
  onView: () => void;
  actions: ChangesTreeRowActions;
  changedPathName?: (path: string) => string;
  testID?: string;
} & LanePlacement;

export function ChangesTreeFileRow(props: ChangesTreeFileRowProps) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const descriptor = () => describeChange(props.file);
  const reviewed = () => props.actions.review?.reviewed === true;
  const name = () => props.changedPathName?.(props.file.path)
    ?? props.file.path.slice(props.file.path.lastIndexOf("/", props.file.path.length - 2) + 1);
  const focused = signal(false);
  effect(() => {
    if (!focused()) return;
    return keymap.bind("space", () => props.actions.onStage(), { when: "always", forFocus: true, overFocused: true });
  });
  return (
    <View testID={props.testID} class={ROW_CLASS}>
      <FileTreeIndentGuides depth={props.depth} />
      <View
        testID={part("row")}
        role="button"
        accessibilityLabel={`${descriptor().code} ${name()}`}
        accessibilityHint={props.file.path}
        accessibilityState={{ current: props.isSelected || undefined }}
        onPress={props.onView}
        onFocus={() => focused.set(true)}
        onBlur={() => focused.set(false)}
        class={cx(
          "group w-max min-w-full shrink-0 flex-row items-center gap-1.5 rounded-s-md py-1",
          FOCUS_FILL,
          props.isSelected ? "bg-interactive-selection text-interactive-selection-foreground" : cx("text-foreground/90", GROUP_HOVER_ROW),
        )}
        style={{ paddingStart: paddingStart(props.depth) }}
      >
        <FileTreeStatusLetter code={descriptor().code} color={descriptor().color} label={template(descriptor().descriptionKey)} />
        <FileTypeIcon filePath={props.file.path} class="size-3.5 shrink-0" />
        <Text class={cx("shrink-0 grow whitespace-nowrap text-[12.5px] leading-[18px]", reviewed() && !props.isSelected && "text-muted-foreground")} style={{ width: "max-content" }}>{name()}</Text>
        {reviewed() ? (
          <FileTreeRowEnd className={REVIEWED_ROW_END_CLASSNAME} fillClass={fileTreeRowEndFill(props.isSelected)}>
            <View class="size-6 items-center justify-center text-status-success">
              <Icon name="checkbox-circle" class="size-3.5" />
            </View>
          </FileTreeRowEnd>
        ) : (
          <FileTreeRowEnd className={ROW_END_CLASSNAME} fillClass={fileTreeRowEndFill(props.isSelected)} />
        )}
      </View>
      <ActionLane testID={part("lane")} actions={props.actions} isActive={props.isSelected} laneEndInset={props.laneEndInset} layoutDirection={props.layoutDirection} />
    </View>
  );
}

export type ChangesTreeDirectoryRowProps = {
  path: string;
  label: string;
  depth: number;
  fileCount: number;
  expanded: boolean;
  onToggle: () => void;
  actions: ChangesTreeRowActions;
  testID?: string;
} & LanePlacement;

export function ChangesTreeDirectoryRow(props: ChangesTreeDirectoryRowProps) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  return (
    <View testID={props.testID} class={ROW_CLASS}>
      <FileTreeIndentGuides depth={props.depth} />
      <View
        testID={part("row")}
        role="button"
        accessibilityLabel={
          props.expanded
            ? t("gitView.changes.collapseDirectoryAria", { path: props.path })
            : t("gitView.changes.expandDirectoryAria", { path: props.path })
        }
        accessibilityState={{ expanded: props.expanded }}
        accessibilityHint={props.path}
        onPress={props.onToggle}
        class={cx("w-max min-w-full shrink-0 flex-row items-center gap-1 rounded-s-md py-1 text-muted-foreground group", GROUP_HOVER_ROW, FOCUS_FILL)}
        style={{ paddingStart: paddingStart(props.depth) }}
      >
        <FileTreeChevron expanded={props.expanded} />
        <Text class="shrink-0 grow whitespace-nowrap text-[12.5px] leading-[18px]" style={{ width: "max-content" }}>{props.label}</Text>
        <FileTreeRowEnd className={ROW_END_CLASSNAME} fillClass={fileTreeRowEndFill(false)}>
          {props.expanded ? null : (
            <Text testID={part("count")} class="text-[12px] leading-[17px] tabular-nums text-muted-foreground transition-opacity group-hover:opacity-0 group-focus-visible:opacity-0">
              {String(props.fileCount)}
            </Text>
          )}
        </FileTreeRowEnd>
      </View>
      <ActionLane testID={part("lane")} actions={props.actions} isActive={false} laneEndInset={props.laneEndInset} layoutDirection={props.layoutDirection} />
    </View>
  );
}

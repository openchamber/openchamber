import { effect, keymap, signal, Text, View } from "nsh";

import { describeChange } from "@/components/views/git/changeStatus";
import type { GitStatus } from "@/lib/api/types";

import { direction, getInlineStartSide, t, translate } from "../lib/i18n";
import { ChangedPathLabel } from "./changed-path-label";
import { cx } from "./class-names";
import { DiffCount } from "./diff-count/diff-count";
import { FileTypeIcon } from "./file-type-icon";
import { Icon } from "./icon";
import { rowTooltip } from "./row-tooltip";
import { Tooltip, TooltipContent } from "./tooltip";
import { TooltipPressable, TooltipView } from "./tooltip-hold";

export type ChangeStatsProps = {
  insertions: number;
  deletions: number;
  hideZero?: boolean;
  isMobile?: boolean;
  testID?: string;
};

export type ChangeRowProps = {
  file: GitStatus["files"][number];
  actionLabel: string;
  actionSymbol: "+" | "-";
  onAction: () => void;
  onViewDiff: () => void;
  onRevert: () => void;
  isReverting: boolean;
  stats?: { insertions: number; deletions: number };
  rowPaddingClassName?: string;
  indentPx?: number;
  actionAtStart?: boolean;
  nameOnly?: boolean;
  showRevert?: boolean;
  isSelected?: boolean;
  isMobile?: boolean;
  testID?: string;
};

const BUTTON = "shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:ring-2";
const PHONE_TEXT = "text-[16px] leading-[23px]";

function changedPathName(path: string): string {
  return path.slice(path.lastIndexOf("/", path.length - 2) + 1);
}

function colorClass(color: string): string {
  const name = /^var\(--([\w-]+)\)$/.exec(color)?.[1];
  return name ? `text-${name}` : "text-muted-foreground";
}

export function ChangeStats(props: ChangeStatsProps) {
  return (
    <DiffCount
      testID={props.testID}
      added={props.insertions}
      removed={props.deletions}
      hideZero={props.hideZero ?? false}
      class={props.isMobile ? PHONE_TEXT : "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]"}
    />
  );
}

export function ChangeRow(props: ChangeRowProps) {
  const descriptor = () => describeChange(props.file);
  const isMobile = () => props.isMobile ?? false;
  const showRevert = () => props.showRevert ?? true;
  const actionAtStart = () => props.actionAtStart ?? false;
  const indicatorLabel = () => translate(descriptor().descriptionKey);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const focused = signal(false);

  effect(() => {
    if (!focused()) return;
    return keymap.bind("space", () => props.onAction(), { forFocus: true });
  });

  const actionButton = () => (
    <TooltipView
      closeOnLift
      testID={part("action")}
      role="button"
      onPress={() => props.onAction()}
      accessibilityLabel={props.actionLabel}
      tooltip={rowTooltip(<Text>{t(props.actionSymbol === "+" ? "contextTooltips.git.stageFile" : "contextTooltips.git.unstageFile")}</Text>)}
      class={`${BUTTON} ${isMobile() ? "size-9" : "size-5 max-[1025px]:pointer-coarse:size-9"} focus-visible:ring-interactive-focus-ring`}
    >
      <Text class={`${isMobile() ? PHONE_TEXT : "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]"} font-semibold`}>{props.actionSymbol}</Text>
    </TooltipView>
  );

  const statsLabel = () => (
    <ChangeStats
      testID={part("stats")}
      insertions={props.stats?.insertions ?? 0}
      deletions={props.stats?.deletions ?? 0}
      hideZero={isMobile()}
      isMobile={isMobile()}
    />
  );

  const revertButton = () =>
    showRevert() && !isMobile() ? (
      <Tooltip sideOffset={8} content={<Text>{t("gitView.changes.revertFileTooltip")}</Text>}>
        <TooltipPressable
          testID={part("revert")}
          role="button"
          onPress={() => props.onRevert()}
          disabled={props.isReverting}
          accessibilityLabel={t("gitView.changes.revertFileAria", { path: props.file.path })}
          class={`${BUTTON} size-5 max-[1025px]:pointer-coarse:size-9 focus-visible:ring-ring disabled:opacity-50`}
        >
          {props.isReverting ? (
            <Icon name="loader-4" class="size-3.5 animate-spin" />
          ) : (
            <Icon name="arrow-go-back" class="size-3.5" />
          )}
        </TooltipPressable>
      </Tooltip>
    ) : null;

  const name = () =>
    props.nameOnly ? (
      <Text
        testID={part("name")}
        tooltip={<TooltipContent><Text style={{ writingDirection: "ltr" }}>{props.file.previousPath ? `${props.file.previousPath} → ${props.file.path}` : props.file.path}</Text></TooltipContent>}
        class={`min-w-0 flex-1 truncate ${isMobile() ? PHONE_TEXT : "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]"}`}
        style={{ writingDirection: "auto", textAlign: getInlineStartSide(direction()) }}
      >
        {props.file.previousPath ? <Text class="text-muted-foreground">{`${changedPathName(props.file.previousPath)} → `}</Text> : null}
        <Text class="text-foreground">{changedPathName(props.file.path)}</Text>
      </Text>
    ) : (
      <ChangedPathLabel
        testID={part("path")}
        path={props.file.path}
        from={props.file.previousPath}
        nameFirst={isMobile()}
        class={`flex-1 ${isMobile() ? PHONE_TEXT : "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]"}`}
      />
    );

  const trailing = () =>
    actionAtStart() ? (
      <>
        {statsLabel()}
        {revertButton()}
      </>
    ) : isMobile() ? (
      <View class="shrink-0 flex-row items-center gap-2">
        {statsLabel()}
        <View class="flex-row items-center gap-2">
          {revertButton()}
          {actionButton()}
        </View>
      </View>
    ) : (
      <View class={`relative min-h-6 max-[1025px]:pointer-coarse:min-h-9 shrink-0 flex-row items-center justify-end ${showRevert() ? "min-w-12 max-[1025px]:pointer-coarse:min-w-20" : "min-w-5 max-[1025px]:pointer-coarse:min-w-9"}`}>
        <View class={props.isReverting ? "opacity-0" : "group-hover:opacity-0 group-has-focus-visible:opacity-0"}>{statsLabel()}</View>
        <View
          testID={part("buttons")}
          class={cx(
            "absolute inset-y-0 end-0 flex-row items-center gap-2",
            !props.isReverting && "opacity-0 group-hover:opacity-100 group-has-focus-visible:opacity-100",
          )}
        >
          {revertButton()}
          {actionButton()}
        </View>
      </View>
    );

  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityState={{ current: props.isSelected ? true : undefined }}
      onPress={() => props.onViewDiff()}
      onLongPress={isMobile() && showRevert() && !props.isReverting ? () => props.onRevert() : undefined}
      onFocus={() => focused.set(true)}
      onBlur={() => focused.set(false)}
      class={cx(
        "group flex-row items-center gap-2",
        props.rowPaddingClassName ?? "px-3",
        isMobile() ? "min-h-11 rounded-md active:bg-interactive-hover" : "py-1.5",
        (props.isSelected ?? false) && "rounded-md bg-interactive-selection/45",
      )}
      style={(props.indentPx ?? 0) > 0 ? { paddingStart: props.indentPx } : undefined}
    >
      {actionAtStart() ? actionButton() : null}
      <Text
        testID={part("status")}
        tooltip={<TooltipContent><Text>{indicatorLabel()}</Text></TooltipContent>}
        accessibilityLabel={indicatorLabel()}
        class={`w-4 text-center ${isMobile() ? PHONE_TEXT : "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]"} font-semibold uppercase ${colorClass(descriptor().color)}`}
      >
        {descriptor().code}
      </Text>
      <FileTypeIcon filePath={props.file.path} class="h-3.5 w-3.5 shrink-0" />
      {name()}
      {trailing()}
    </View>
  );
}

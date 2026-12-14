import { platform, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { Tooltip } from "./tooltip";

export type HunkDiffAction = "stage" | "unstage" | "discard";

export type HunkBusyState = {
  index: number;
  action: HunkDiffAction;
} | null;

export type HunkActionsProps = {
  index: number;
  revealed: boolean;
  staged: boolean;
  busyHunk: HunkBusyState;
  disabled: boolean;
  onAction: (hunkIndex: number, action: HunkDiffAction) => void;
  actionOffset?: number;
  testID?: string;
};

const STAGED = ["unstage"] as const;
const UNSTAGED = ["discard", "stage"] as const;
const touch = platform.idiom === "phone" || platform.idiom === "pad";

const ACTION = {
  stage: {
    label: "diffView.hunk.stageTitle",
    tooltip: "contextTooltips.diff.hunkStage",
    color: "text-status-success hover:text-status-success",
  },
  unstage: {
    label: "diffView.hunk.unstageTitle",
    tooltip: "contextTooltips.diff.hunkUnstage",
    color: "text-muted-foreground hover:text-foreground",
  },
  discard: {
    label: "diffView.hunk.discardTitle",
    tooltip: "contextTooltips.diff.hunkDiscard",
    color: "text-status-error hover:text-status-error",
  },
} as const;

export function HunkActions(props: HunkActionsProps) {
  const revealed = () => touch || props.revealed || props.busyHunk?.index === props.index;
  const disabled = () => props.disabled || props.busyHunk !== null;
  return (
    <View class="absolute end-3 z-20" style={{ top: props.actionOffset ?? 4, pointerEvents: "box-none" }}>
      <View
        testID={props.testID}
        class={cx(
          "flex-row items-center gap-0.5 rounded-full border border-interactive-border/45 bg-surface-background/95 px-1 py-0.5 shadow-sm backdrop-blur-md transition-opacity",
          !revealed() && "opacity-0 hover:opacity-100 focus-within:opacity-100",
        )}
      >
        {(props.staged ? STAGED : UNSTAGED).map((action) => {
          const config = ACTION[action];
          const busy = () => props.busyHunk?.index === props.index && props.busyHunk.action === action;
          const id = () => props.testID && `${props.testID}-${action}`;
          return (
            <View focusable={false} onPress={disabled() ? () => undefined : undefined}>
              <Tooltip
                sideOffset={6}
                triggerTestID={id() && `${id()}-${busy() ? "busy-trigger" : "hint"}`}
                testID={id() && `${id()}-tooltip`}
                content={<Text>{t(config.tooltip)}</Text>}
              >
                <Button
                  testID={id()}
                  variant="ghost"
                  size="xs"
                  class={`rounded-full px-1.5 bg-transparent hover:bg-transparent focus-visible:bg-interactive-hover ${config.color}`}
                  disabled={disabled()}
                  accessibilityLabel={t(config.label, { index: props.index + 1 })}
                  onPress={() => props.onAction(props.index, action)}
                >
                  <Icon
                    name={busy() ? "loader-4" : action === "stage" ? "add" : "arrow-go-back"}
                    class={cx(
                      "pointer-events-none",
                      action === "stage" ? "size-4" : "size-3.5",
                      busy() ? "animate-spin" : action !== "stage" && "rtl:-scale-x-100",
                    )}
                  />
                </Button>
              </Tooltip>
            </View>
          );
        })}
      </View>
    </View>
  );
}

import { cleanup, computed, createMotion, Image, signal, Text, View } from "nsh";

import type { GitMergeInProgress, GitRebaseInProgress } from "@/lib/api/types";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { icons } from "./icons";
import { Tooltip } from "./tooltip";

export type InProgressOperationBannerProps = {
  mergeInProgress: GitMergeInProgress | null | undefined;
  rebaseInProgress: GitRebaseInProgress | null | undefined;
  onContinue: () => Promise<void>;
  onAbort: () => Promise<void>;
  onResolveWithAI?: () => void;
  conflictCount?: number;
  isLoading?: boolean;
  testID?: string;
};

const ACTIONS = {
  abort: {
    label: "gitView.operation.abort",
    tooltip: "contextTooltips.git.abortOperation",
    icon: "close",
  },
  continue: {
    label: "gitView.operation.continue",
    tooltip: "contextTooltips.git.continueOperation",
    icon: "check",
  },
  resolve: {
    label: "gitView.operation.resolveWithAi",
    tooltip: "contextTooltips.git.resolveWithAgent",
    icon: null,
  },
} as const;

const ICON_CLASS = "size-4 shrink-0 tint-current";
const MICRO = "text-start text-[12px] leading-[17px] text-muted-foreground";

function PendingIcon(props: { testID?: string }) {
  const spin = createMotion({ enter: "spin", duration: 1000, easing: "linear" });
  cleanup(() => spin.stop());
  return (
    <View testID={props.testID} class="size-4 shrink-0" accessibilityElementsHidden>
      <Image src={icons["loader-4"]} class={ICON_CLASS} style={spin.style} />
    </View>
  );
}

function OperationAction(props: {
  action: keyof typeof ACTIONS;
  testID?: string;
  pending?: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const action = ACTIONS[props.action];
  const icon = action.icon;
  const label = () => t(action.label);
  return (
    <Tooltip
      testID={props.testID && `${props.testID}-tooltip`}
      triggerTestID={props.testID && `${props.testID}-trigger`}
      triggerClass="shrink-0 flex-row"
      sideOffset={8}
      content={<Text>{t(action.tooltip)}</Text>}
    >
      <Button
        testID={props.testID}
        size="sm"
        variant={props.action === "abort" ? "ghost" : "default"}
        onPress={props.onPress}
        disabled={props.disabled}
        class={icon ? `gap-1.5 px-2 ${FOCUS_FILL}` : FOCUS_FILL}
        accessibilityLabel={label()}
      >
        {props.pending ? (
          <PendingIcon testID={props.testID && `${props.testID}-pending`} />
        ) : icon ? (
          <Icon name={icon} class={ICON_CLASS} accessibilityElementsHidden />
        ) : null}
        <Text>{label()}</Text>
      </Button>
    </Tooltip>
  );
}

export function InProgressOperationBanner(props: InProgressOperationBannerProps) {
  const processing = signal<"continue" | "abort" | null>(null);
  const disabled = () => processing() !== null || props.isLoading === true;
  const count = () => props.conflictCount ?? 0;
  const conflicts = () => count() > 0;
  const operation = computed(() => {
    if (props.mergeInProgress?.head) return "merge";
    if (props.rebaseInProgress?.headName || props.rebaseInProgress?.onto) return "rebase";
    return null;
  });
  const id = (part: string) => props.testID && `${props.testID}-${part}`;

  const run = async (action: "continue" | "abort") => {
    if (disabled()) return;
    processing.set(action);
    try {
      await (action === "continue" ? props.onContinue() : props.onAbort());
    } finally {
      processing.set(null);
    }
  };

  const title = () => {
    const operationLabel = t(operation() === "merge" ? "gitView.operation.merge" : "gitView.operation.rebase");
    if (!conflicts()) return t("gitView.operation.inProgressTitle", { operation: operationLabel });
    const key = count() === 1 ? "gitView.operation.inProgressTitleOneConflict" : "gitView.operation.inProgressTitleManyConflicts";
    return t(key, { operation: operationLabel, count: count() });
  };

  const description = () => {
    const { mergeInProgress, rebaseInProgress } = props;
    if (mergeInProgress) {
      return mergeInProgress.message
        ? t("gitView.operation.mergingMessage", { message: mergeInProgress.message })
        : t("gitView.operation.mergeInProgressWithHead", { head: mergeInProgress.head });
    }
    return rebaseInProgress?.headName
      ? t("gitView.operation.rebasingOnto", { headName: rebaseInProgress.headName, onto: rebaseInProgress.onto || "" })
      : t("gitView.operation.rebaseInProgress");
  };

  return () => operation() ? (
    <View testID={props.testID} class="mx-4 mt-3 overflow-hidden rounded-[9px] bg-status-warning-background">
      <View class="gap-3 p-3">
        <View class="min-w-0">
          <Text testID={id("title")} class="text-start text-[16px] leading-[24px] text-status-warning">{title()}</Text>
          <Text testID={id("description")} class={`break-words ${MICRO}`}>{description()}</Text>
        </View>
        <View class="flex-row flex-wrap items-center justify-between gap-2">
          <Text testID={id("hint")} class={`min-w-[192px] flex-1 ${MICRO}`}>
            {t(conflicts() ? "gitView.operation.resolveConflictsHint" : "gitView.operation.readyToContinueHint")}
          </Text>
          <View class="shrink-0 flex-row items-center gap-1.5">
            <OperationAction
              action="abort"
              testID={id("abort")}
              pending={processing() === "abort"}
              disabled={disabled()}
              onPress={() => run("abort")}
            />
            {conflicts() ? (
              props.onResolveWithAI ? (
                <OperationAction action="resolve" testID={id("resolve")} disabled={disabled()} onPress={() => props.onResolveWithAI?.()} />
              ) : null
            ) : (
              <OperationAction
                action="continue"
                testID={id("continue")}
                pending={processing() === "continue"}
                disabled={disabled()}
                onPress={() => run("continue")}
              />
            )}
          </View>
        </View>
      </View>
    </View>
  ) : null;
}

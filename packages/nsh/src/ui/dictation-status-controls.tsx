import { Text, View } from "nsh";

import type { DictationStatusActions, FieldRecordingView } from "@/lib/dictation/fieldDictation";

import { t } from "../lib/i18n";
import { memo } from "../state/bind";
import { cx } from "./class-names";
import { waitingBlink } from "./clock";
import { DictationWaveform } from "./dictation-waveform";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { rowTooltip } from "./row-tooltip";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

const META = "text-[12.5px] leading-[18px]";

export type DictationStatusControlsProps = {
  view: FieldRecordingView;
  actions: DictationStatusActions | null | undefined;
  buttonClassName: string;
  iconClassName?: string;
  statusClassName?: string;
  testID?: string;
};

type FailedAction = { key: string; label: string; icon: IconName; run: () => void };

const durationText = (duration: number) => `${Math.floor(duration / 60)}:${String(duration % 60).padStart(2, "0")}`;

export function DictationStatusControls(props: DictationStatusControlsProps) {
  const iconClass = () => props.iconClassName ?? "h-4 w-4";
  const recording = () => props.view.status === "recording";
  const blink = waitingBlink(recording);
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);

  const actionButton = (key: string, label: string, icon: IconName, run: () => void, extraClass?: string) => (
    <Tooltip side="top" sideOffset={6} content={<Text>{label}</Text>} triggerClass="shrink-0">
      <TooltipPressable
        testID={part(key)}
        role="button"
        accessibilityLabel={label}
        onPress={run}
        class={cx(props.buttonClassName, extraClass)}
      >
        <Icon name={icon} class={iconClass()} />
      </TooltipPressable>
    </Tooltip>
  );

  const uploading = () => (
    <View testID={part("status")} class={cx("min-w-0 flex-row items-center gap-1.5 text-muted-foreground", META, props.statusClassName)} accessibilityLiveRegion="polite">
      <Icon name="loader-4" class={cx(iconClass(), "shrink-0 animate-spin")} />
      <Text class="truncate whitespace-nowrap">{t("chat.dictation.processing")}</Text>
    </View>
  );

  const recordingView = () => {
    const downloadingModel = () => props.view.errorReason === "model_download_in_progress";
    return (
      <>
        <View
          testID={part("status")}
          accessibilityLabel={t("chat.dictation.listening")}
          accessibilityLiveRegion="polite"
          class={cx("min-w-0 flex-row items-center gap-1.5", props.statusClassName)}
        >
          <View class="relative size-1.5 shrink-0" accessibilityElementsHidden>
            <View testID={part("dot")} class={cx("relative size-1.5 rounded-full bg-status-error", blink() && "opacity-40")} />
          </View>
          {downloadingModel() ? (
            <Text class={cx("truncate whitespace-nowrap text-muted-foreground", META)}>{t("chat.dictation.downloadingModel")}</Text>
          ) : props.actions ? (
            <DictationWaveform subscribeLevel={props.actions.subscribeLevel} class="block h-4 w-12 min-w-0" />
          ) : null}
          <Text testID={part("duration")} class={cx("shrink-0 tabular-nums text-muted-foreground", META)}>
            {durationText(props.view.duration)}
          </Text>
        </View>
        {actionButton("cancel", t("chat.dictation.cancel"), "close", () => props.actions?.cancel())}
        {actionButton("insert", t("chat.dictation.insert"), "check", () => props.actions?.finish(), "text-primary hover:text-primary")}
      </>
    );
  };

  const failed = () => {
    const actions = (): FailedAction[] => {
      const list: FailedAction[] = [
        { key: "discard", label: t("chat.dictation.discard"), icon: "close", run: () => props.actions?.discard() },
        { key: "retry", label: t("chat.dictation.retry"), icon: "refresh", run: () => props.actions?.retry() },
      ];
      if (props.view.partialTranscript.trim()) {
        list.push({ key: "accept", label: t("chat.dictation.insert"), icon: "check", run: () => props.actions?.acceptPartial() });
      }
      return list;
    };
    return (
      <>
        <Text
          testID={part("status")}
          accessibilityLiveRegion="polite"
          class={cx("min-w-0 truncate whitespace-nowrap text-status-error-text", META, props.statusClassName)}
          tooltip={rowTooltip(props.view.error)}
        >
          {t("chat.dictation.failed")}
        </Text>
        {actions().map(({ key, label, icon, run }) => actionButton(key, label, icon, run))}
      </>
    );
  };

  const shown = memo(() => props.view.status);
  return () => {
    const status = shown();
    if (status === "uploading") return uploading();
    if (status === "recording") return recordingView();
    if (status === "failed") return failed();
    return null;
  };
}

import { Text, View } from "nsh";

import { formatEffortLabel, getEffortTone } from "@/components/chat/mobileControlsUtils";
import { isAutoModel } from "@/lib/routing/autoModel";
import { useConfigStore } from "@/stores/useConfigStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { cx } from "./class-names";

export type MobileEffortButtonProps = {
  onCycleThinking: () => void;
  onOpenThinking: () => void;
  className?: string;
  testID?: string;
};

const TONE = {
  default: "text-muted-foreground",
  info: "text-status-info-text opacity-75",
  warning: "text-status-warning-text opacity-75",
  error: "text-status-error-text opacity-75",
} as const;

export function MobileEffortButton(props: MobileEffortButtonProps) {
  const visible = select(useConfigStore, (state) =>
    !isAutoModel(state.currentProviderId, state.currentModelId) && state.getCurrentModelVariants().length > 0);
  const variant = select(useConfigStore, (state) => {
    const { override } = state.currentVariantSelection;
    return override === null ? undefined : override ?? state.currentVariant;
  });
  const label = () => {
    const current = variant();
    return current ? formatEffortLabel(current) : t("chat.modelControls.default");
  };
  let cancelled = false;
  const cancel = () => { cancelled = true; };

  return () => visible() ? (
    <View
      testID={props.testID}
      role="button"
      accessible
      accessibilityLabel={`${t("chat.modelControls.thinking")}: ${label()}`}
      delayLongPress={500}
      onPressDown={() => { cancelled = false; }}
      onMouseLeave={cancel}
      onTouchCancel={cancel}
      onContextMenu={() => undefined}
      onPress={(event) => {
        if (event.clickCount !== 0 && !cancelled) props.onCycleThinking();
      }}
      onLongPress={() => {
        if (cancelled) return;
        cancel();
        props.onOpenThinking();
      }}
      class={cx(
        "-my-[5px] h-9 min-w-0 shrink-0 flex-row items-center gap-1 rounded-[9px] px-1.5",
        "text-[16px] leading-[23px] font-medium lowercase text-muted-foreground antialiased hover:bg-interactive-hover focus-visible:bg-interactive-hover",
        props.className,
      )}
    >
      <Text testID={props.testID && `${props.testID}-separator`} accessibilityElementsHidden class="opacity-60">/</Text>
      <Text testID={props.testID && `${props.testID}-label`} class={cx("whitespace-nowrap", TONE[getEffortTone(variant())])}>
        {label()}
      </Text>
    </View>
  ) : null;
}

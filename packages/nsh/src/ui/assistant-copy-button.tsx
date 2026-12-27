import { batch, cleanup, computed, effect, inputModality, signal, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { givenProps } from "./given-props";
import { Icon } from "./icon";
import { TooltipContent } from "./tooltip";
import { AttachedHold, takesTooltipPress, useAttachedHold } from "./tooltip-hold";

type AssistantCopyButtonProps = {
  hasCopyableText: boolean;
  isTouchContext: boolean;
  onCopyMessage: () => void | boolean | Promise<void | boolean>;
  onVisibilityChange?: (visible: boolean) => void;
  buttonClass?: string;
  iconClass?: string;
  tooltipLabel?: string;
  closeOnLift?: boolean;
  ids?: { button: string; icon: string; tooltip: string };
};

export function AssistantCopyButton(props: AssistantCopyButtonProps) {
  const hint = signal(false);
  const copied = signal(false);
  const tooltipOpen = signal(false);
  let hintTimer: ReturnType<typeof setTimeout> | undefined;
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;
  let lifetime = 0;

  const cancel = () => {
    lifetime++;
    clearTimeout(hintTimer);
    clearTimeout(copiedTimer);
  };
  cleanup(cancel);

  effect(() => {
    if (props.hasCopyableText) return;
    cancel();
    batch(() => {
      copied.set(false);
      hint.set(false);
      tooltipOpen.set(false);
    });
  });

  const visible = computed(() => props.hasCopyableText && (hint() || copied()));
  effect(() => props.onVisibilityChange?.(visible()));

  const copy = async () => {
    if (!props.hasCopyableText) return;
    tooltipOpen.set(false);
    const started = lifetime;
    const result = await props.onCopyMessage();
    if (result === false || started !== lifetime || !props.hasCopyableText) return;

    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => copied.set(false), 2000);
    batch(() => {
      copied.set(true);
      if (props.isTouchContext) {
        clearTimeout(hintTimer);
        hint.set(true);
        hintTimer = setTimeout(() => hint.set(false), 1800);
      }
    });
  };

  const hold = useAttachedHold(() => props.closeOnLift === true);
  const given = givenProps({
    get testID() { return props.ids?.button; },
    get accessibilityLabel() { return t("chat.messageBody.actions.copyMessageAria"); },
    get accessibilityElementsHidden() { return !props.hasCopyableText; },
    get disabled() { return !props.hasCopyableText; },
    get focusable() { return props.hasCopyableText; },
    get class() { return `shrink-0 items-center justify-center rounded-[7px] text-muted-foreground disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-ring ${props.buttonClass ?? "size-6 focus-visible:bg-interactive-hover"} ${props.hasCopyableText ? "hover:text-foreground" : ""}`; },
    get delayLongPress() { return hold.delay(); },
    get onTouchStartCapture() { return hold.events.onTouchStartCapture; },
    get onTouchMoveCapture() { return hold.events.onTouchMoveCapture; },
    get onTouchEndCapture() { return hold.events.onTouchEndCapture; },
    get onTouchCancelCapture() { return hold.events.onTouchCancelCapture; },
  });

  const button = () => (
    <View
      role="button"
      {...given}
      onPress={() => {
        if (!takesTooltipPress()) void copy();
      }}
      onFocus={() => {
        if (!props.hasCopyableText) return;
        hint.set(true);
        if (inputModality() === "keyboard") tooltipOpen.set(true);
      }}
      onBlur={() => {
        if (!copied()) hint.set(false);
        tooltipOpen.set(false);
      }}
      tooltip={
        <TooltipContent
          testID={props.ids?.tooltip}
          sideOffset={6}
          disabled={!props.hasCopyableText}
          open={tooltipOpen()}
          onOpenChange={tooltipOpen.set}
        >
          <Text>{props.tooltipLabel ?? t("chat.messageBody.actions.copyAnswer")}</Text>
        </TooltipContent>
      }
    >
      <Icon
        testID={props.ids?.icon}
        name={copied() ? "check" : "file-copy"}
        class={`${props.iconClass ?? ""} ${copied() ? "text-status-success" : ""}`}
      />
    </View>
  );
  return <AttachedHold.Provider value={hold.slot}>{button}</AttachedHold.Provider>;
}

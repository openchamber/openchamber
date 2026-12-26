import { batch, cleanup, computed, effect, inputModality, signal, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { givenProps } from "./given-props";
import { Icon } from "./icon";
import { TooltipContent } from "./tooltip";

type AssistantCopyButtonProps = {
  hasCopyableText: boolean;
  isTouchContext: boolean;
  onCopyMessage: () => void | boolean | Promise<void | boolean>;
  onVisibilityChange?: (visible: boolean) => void;
  buttonClass?: string;
  iconClass?: string;
  tooltipLabel?: string;
  ids?: { button: string; icon: string; tooltip: string };
};

export function AssistantCopyButton(props: AssistantCopyButtonProps) {
  const hint = signal(false);
  const copied = signal(false);
  const tooltipOpen = signal(false);
  const longPress = signal<"held" | "released" | null>(null);
  let hintTimer: ReturnType<typeof setTimeout> | undefined;
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;
  let tooltipTimer: ReturnType<typeof setTimeout> | undefined;
  let lifetime = 0;

  const cancel = () => {
    lifetime++;
    clearTimeout(hintTimer);
    clearTimeout(copiedTimer);
    clearTimeout(tooltipTimer);
  };
  cleanup(cancel);

  effect(() => {
    if (props.hasCopyableText) return;
    cancel();
    batch(() => {
      copied.set(false);
      hint.set(false);
      tooltipOpen.set(false);
      longPress.set(null);
    });
  });

  const visible = computed(() => props.hasCopyableText && (hint() || copied()));
  effect(() => props.onVisibilityChange?.(visible()));

  const closeTooltip = () => {
    clearTimeout(tooltipTimer);
    batch(() => {
      longPress.set(null);
      tooltipOpen.set(false);
    });
  };

  const copy = async () => {
    if (!props.hasCopyableText) return;
    closeTooltip();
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

  const hold = () => {
    clearTimeout(tooltipTimer);
    longPress.set("held");
  };
  const lift = () => {
    if (longPress() !== "held") return;
    longPress.set("released");
    tooltipTimer = setTimeout(closeTooltip, 1600);
  };
  const given = givenProps({
    get testID() { return props.ids?.button; },
    get accessibilityLabel() { return t("chat.messageBody.actions.copyMessageAria"); },
    get accessibilityElementsHidden() { return !props.hasCopyableText; },
    get disabled() { return !props.hasCopyableText; },
    get focusable() { return props.hasCopyableText; },
    get class() { return `shrink-0 items-center justify-center rounded-[7px] text-muted-foreground disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-ring ${props.buttonClass ?? "size-6 focus-visible:bg-interactive-hover"} ${props.hasCopyableText && longPress() !== "held" ? "hover:text-foreground" : ""}`; },
    get delayLongPress() { return props.isTouchContext ? 600 : undefined; },
    get onLongPress() { return props.isTouchContext ? hold : undefined; },
    get onPressUp() { return props.isTouchContext ? lift : undefined; },
  });

  return (
    <View
      role="button"
      {...given}
      onPress={() => void copy()}
      onFocus={() => {
        if (!props.hasCopyableText) return;
        hint.set(true);
        if (inputModality() === "keyboard") tooltipOpen.set(true);
      }}
      onBlur={() => {
        if (!copied()) hint.set(false);
        if (longPress() === null) tooltipOpen.set(false);
      }}
      tooltip={
        <TooltipContent
          testID={props.ids?.tooltip}
          sideOffset={6}
          disabled={!props.hasCopyableText}
          open={longPress() !== null || tooltipOpen()}
          onOpenChange={(open) => {
            if (longPress() === null) tooltipOpen.set(open);
          }}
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
}

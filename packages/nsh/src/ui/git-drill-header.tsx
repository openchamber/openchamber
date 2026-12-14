import { cleanup, effect, keymap, platform, signal, Text, untracked, View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { TooltipContent } from "./tooltip";

export type GitDrillHeaderProps = {
  backLabel: string;
  onBack: () => void;
  title: string;
  meta: JSX.Element;
  actions?: JSX.Element;
  focusOnMount?: boolean;
  onFocused?: () => void;
  testID?: string;
};

const touch = platform.idiom === "phone" || platform.idiom === "pad";

export function GitDrillHeader(props: GitDrillHeaderProps) {
  const back = signal<ViewRef | undefined>(undefined);
  const tooltipOpen = signal(false);
  let pointerDown = false;
  let held = false;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;

  effect(() => {
    const node = back();
    if (!node || !props.focusOnMount) return;
    node.focus();
    untracked(() => props.onFocused?.());
  });

  effect(() => {
    if (tooltipOpen()) cleanup(keymap.bind("escape", () => tooltipOpen.set(false)));
  });

  const clearCloseTimer = () => {
    if (closeTimer !== undefined) clearTimeout(closeTimer);
  };
  const scheduleClose = () => {
    clearCloseTimer();
    closeTimer = setTimeout(() => tooltipOpen.set(false), 1600);
  };
  cleanup(clearCloseTimer);

  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  return (
    <View testID={props.testID} class="flex-row shrink-0 items-center gap-1 border-b border-oc-edge-muted py-1.5 ps-1.5 pe-2">
      <View
        ref={back.set}
        testID={id("back")}
        role="button"
        accessibilityLabel={props.backLabel}
        class={`relative size-7 shrink-0 items-center justify-center rounded-[7px] text-muted-foreground hover:bg-interactive-hover hover:text-foreground ${FOCUS_FILL}`}
        onPressDown={() => {
          pointerDown = true;
          held = false;
          clearCloseTimer();
        }}
        onPressUp={() => {
          pointerDown = false;
          if (held) scheduleClose();
        }}
        onLongPress={touch ? () => {
          held = true;
          tooltipOpen.set(true);
          scheduleClose();
        } : undefined}
        delayLongPress={600}
        onPress={() => {
          if (held) return;
          tooltipOpen.set(false);
          props.onBack();
        }}
        onFocus={() => {
          if (!pointerDown && !touch) tooltipOpen.set(true);
        }}
        onBlur={() => tooltipOpen.set(false)}
        tooltip={
          <TooltipContent
            testID={id("back-tooltip")}
            side="bottom"
            sideOffset={6}
            open={tooltipOpen()}
            onOpenChange={tooltipOpen.set}
          >
            <Text>{props.backLabel}</Text>
          </TooltipContent>
        }
      >
        <View accessibilityElementsHidden class="pointer-events-none">
          <Icon name="arrow-left" class="size-4 rtl:-scale-x-100" />
        </View>
      </View>
      <View class="min-w-0 flex-1 ps-0.5">
        {props.title ? (
          <Text
            testID={id("title")}
            class="truncate text-[13.5px] leading-[20px] font-semibold text-foreground"
            style={{ writingDirection: "auto", textAlign: "start" }}
            tooltip={<TooltipContent><Text>{props.title}</Text></TooltipContent>}
          >
            {props.title}
          </Text>
        ) : null}
        <View class="flex-row min-w-0 items-center gap-1.5 text-[12px] leading-[17px] text-muted-foreground">
          {props.meta}
        </View>
      </View>
      {props.actions ? <View class="flex-row shrink-0 items-center gap-0.5">{props.actions}</View> : null}
    </View>
  );
}

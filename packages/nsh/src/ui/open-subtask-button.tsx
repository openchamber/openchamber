import { cleanup, effect, keymap, platform, signal, View, windowSize } from "nsh";

import { t } from "../lib/i18n";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { rowTooltip } from "./row-tooltip";
import { TOOLTIP_DELAY } from "./tooltip";
import { takesTooltipPress, touchHold } from "./tooltip-hold";

export type OpenSubtaskButtonProps = {
  sessionId: string;
  agent: string | undefined;
  isMobile: boolean;
  agentLabel?: string;
  openSubtask?: (sessionId: string, label: string, isMobile: boolean) => void;
  touchTarget?: boolean;
  testID?: string;
};

export function OpenSubtaskButton(props: OpenSubtaskButtonProps) {
  const agentLabel = () => {
    const agent = props.agent ?? "subagent";
    return props.agentLabel ?? agent.charAt(0).toUpperCase() + agent.slice(1);
  };
  const label = () => t("chat.toolPart.openSubtask", { type: agentLabel() });
  const touchTarget = () => props.touchTarget ?? (!platform.desktop && windowSize().width <= 1024);
  const tooltipOpen = signal(false);
  let hoverTimer: number | undefined;
  let pointerDown = false;
  const finger = touchHold(() => false, () => true);
  const shown = () => tooltipOpen() || finger.open();

  const cancelHover = () => {
    if (hoverTimer !== undefined) clearTimeout(hoverTimer);
    hoverTimer = undefined;
  };
  const closeTooltip = () => {
    cancelHover();
    tooltipOpen.set(false);
  };
  cleanup(cancelHover);
  effect(() => {
    if (tooltipOpen()) return keymap.bind("escape", closeTooltip, { when: "always" });
  });

  return (
    <View
      testID={props.testID}
      role="button"
      accessible
      accessibilityLabel={label()}
      hitSlop={touchTarget() ? { top: 10, bottom: 10 } : undefined}
      class={`h-4 shrink-0 items-center justify-center rounded-[4px] text-tools-icon opacity-60 transition-opacity duration-150 hover:opacity-100 focus-visible:opacity-100 cursor-pointer ${FOCUS_FILL} ${touchTarget() ? "w-9" : "w-4"}`}
      onMouseEnter={(event) => {
        if (event.pointerType === "touch" || event.pointerType === "pen") return;
        cancelHover();
        hoverTimer = setTimeout(() => {
          hoverTimer = undefined;
          tooltipOpen.set(true);
        }, TOOLTIP_DELAY);
      }}
      onMouseLeave={closeTooltip}
      onFocus={() => {
        if (!pointerDown) tooltipOpen.set(true);
      }}
      onBlur={closeTooltip}
      onTouchStart={(event) => event.stopPropagation()}
      onPressDown={(event) => {
        if (event.clickCount === 0) return;
        pointerDown = true;
        closeTooltip();
      }}
      onPressUp={() => {
        pointerDown = false;
      }}
      {...finger.events}
      onPress={(event) => {
        if (takesTooltipPress()) return;
        if (event.clickCount !== 0) closeTooltip();
        props.openSubtask?.(props.sessionId, agentLabel(), props.isMobile);
      }}
      tooltip={shown() ? rowTooltip(label(), {
        open: true,
        testID: props.testID ? `${props.testID}-tooltip` : undefined,
      }) : undefined}
    >
      <Icon name="external-link" class="size-3" />
    </View>
  );
}

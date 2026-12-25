import { cleanup, effect, inputModality, signal, View } from "nsh";
import type { JSX } from "nsh";
import { HoverCard } from "nsh/base";

import { DROPDOWN_MENU_ORIGIN } from "./dropdown-menu/dropdown-menu";
import { MenuTooltipScope, tooltipBlockedByMenu } from "./dropdown-menu/menu-window-dismiss";
import { InputEscapeAction } from "./input/input";
import { mouseRest } from "./mouse-rest";
import { Tooltip } from "./tooltip";
import { closeHintOnEscape } from "./tooltip-escape";

const REACH_CARD_MS = 40;

export type HoverableTooltipProps = {
  content: () => JSX.Element;
  delay: number;
  triggerClass?: string;
  testID?: string;
  children?: JSX.Element;
};

export function HoverableTooltip(props: HoverableTooltipProps) {
  const open = signal(false);
  const below = signal(false);
  const scope = MenuTooltipScope();
  const closeDialog = InputEscapeAction();
  const rest = mouseRest(props.delay, () => open.set(true));
  cleanup(rest.stop);
  const dismiss = () => {
    rest.dismiss();
    open.set(false);
  };
  effect(() => {
    if (tooltipBlockedByMenu(scope)) dismiss();
  });
  effect(() => {
    if (open()) return closeHintOnEscape(dismiss, closeDialog);
  });
  return (
    <Tooltip delay={Infinity} align="start" sideOffset={8} content={props.content()} triggerClass={props.triggerClass}>
      <HoverCard
        class="min-w-0 shrink"
        open={open()}
        onOpenChange={(event) => {
          if (event.reason === "triggerPress") return;
          if (event.reason === "hover") open.set(event.open);
          else dismiss();
        }}
        onPosition={({ placement }) => below.set(placement === "bottom")}
        placement="top"
        align="start"
        openDelay={Infinity}
        closeDelay={REACH_CARD_MS}
        popupClass={`transition duration-[251ms] ease-[cubic-bezier(0.26,0.2,0.13,1)] motion-reduce:transition-opacity ${DROPDOWN_MENU_ORIGIN.top.start}`}
        popupStartingClass="opacity-0 scale-95"
        popupEndingClass="opacity-0 scale-95 duration-[110ms] ease-in"
        trigger={
          <View
            class="min-w-0 shrink"
            onMouseEnter={rest.events.onMouseEnter}
            onMouseMove={rest.events.onMouseMove}
            onMouseLeave={rest.events.onMouseLeave}
            onFocusIn={() => {
              if (inputModality() === "keyboard" && !tooltipBlockedByMenu(scope)) open.set(true);
            }}
            onFocusOut={() => open.set(false)}
          >
            {props.children}
          </View>
        }
      >
        <View testID={props.testID} class={below() ? "pt-2" : "pb-2"}>
          <View class="overflow-hidden rounded-xl border border-oc-edge bg-oc-glass-tooltip px-3 py-1.5 text-[12.5px] leading-[18px] text-balance text-surface-elevated-foreground antialiased backdrop-blur-[22px] backdrop-saturate-[124%] dark:backdrop-blur-[26px] dark:backdrop-saturate-[116%]">
            {props.content()}
          </View>
        </View>
      </HoverCard>
    </Tooltip>
  );
}

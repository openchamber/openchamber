import { Text, View } from "nsh";

import { Tooltip } from "../../src/ui/tooltip";
import { TooltipPressable } from "../../src/ui/tooltip-hold";
import { TOOLTIP_TRIGGER, tooltipStates } from "../../src/ui/tooltip.states";
import { probe } from "../probe";

export function TooltipFixture() {
  return (
    <View testID="fixture" class="self-start w-[760px] flex-row flex-wrap gap-16 px-16 py-14 bg-background text-foreground">
      {tooltipStates.map((state) => (
        <Tooltip
          triggerTestID={`${state.id}-trigger`}
          testID={`${state.id}-content`}
          open={state.open ? true : undefined}
          side={state.side}
          surface={state.surface}
          showArrow={state.arrow}
          onOpenChange={(open) => probe(`open:${state.id}:${open}`)()}
          triggerClass="items-center justify-center rounded-[7px] bg-interactive-hover text-[13px] leading-[19.5px] antialiased"
          content={state.content}
        >
          <TooltipPressable style={TOOLTIP_TRIGGER} class="items-center justify-center" onPress={probe(`press:${state.id}`)}>
            <Text>{state.label}</Text>
          </TooltipPressable>
        </Tooltip>
      ))}
    </View>
  );
}

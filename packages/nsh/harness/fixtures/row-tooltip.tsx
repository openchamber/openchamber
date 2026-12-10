import { Text, View } from "nsh";

import { longPressTooltip, rowTooltip } from "../../src/ui/row-tooltip";
import { ROW_CONTROL, rowTooltipStates } from "../../src/ui/row-tooltip.states";
import { probe } from "../probe";

export function RowTooltipFixture() {
  return (
    <View testID="fixture" class="self-start flex-row gap-2 p-12 bg-background text-foreground">
      {rowTooltipStates.map((state) => {
        const touch = longPressTooltip();
        return (
          <View
            testID={state.id}
            role="button"
            accessibilityLabel={state.label ?? undefined}
            style={ROW_CONTROL}
            class="items-center justify-center rounded-[7px] bg-interactive-hover text-[13px] leading-[19.5px] antialiased"
            onPress={probe(`press:${state.id}`)}
            onLongPress={touch.onLongPress}
            tooltip={rowTooltip(state.label, {
              side: state.side,
              open: state.open ? true : touch.open(),
              testID: `${state.id}-tooltip`,
            })}
          >
            <Text>{state.glyph}</Text>
          </View>
        );
      })}
    </View>
  );
}

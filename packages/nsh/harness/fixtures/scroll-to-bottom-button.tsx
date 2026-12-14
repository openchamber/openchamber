import { View } from "nsh";

import ScrollToBottomButton from "../../src/ui/scroll-to-bottom-button";
import { SCROLL_BOTTOM_FRAME_HEIGHT, scrollToBottomButtonStates } from "../../src/ui/scroll-to-bottom-button.states";
import { probe } from "../probe";

export function ScrollToBottomButtonFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {scrollToBottomButtonStates.map(({ id, width, direction, workingLabel, canBackground, props }) => (
        <View testID={`${id}-frame`} class="justify-end" style={{ width, height: SCROLL_BOTTOM_FRAME_HEIGHT, direction }}>
          <View class="relative h-2 w-full">
            <ScrollToBottomButton
              testID={id}
              {...props}
              workingLabel={workingLabel}
              canBackground={canBackground}
              onBackgroundWork={probe(`${id}:background`)}
              onClick={probe(`${id}:bottom`)}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

import { View } from "nsh";

import { LinkedItemOpenControl } from "../../src/ui/linked-item-open-control";
import { linkedItemOpenControlStates } from "../../src/ui/linked-item-open-control.states";
import { probe } from "../probe";

export function LinkedItemOpenControlFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {linkedItemOpenControlStates.map(({ id, width, direction, url, isExternalHttpUrl, dimmed }) => (
        <View
          testID={`${id}-frame`}
          class="h-8 flex-row items-center"
          style={{ width, direction, opacity: dimmed ? 0.5 : 1 }}
          focusable={false}
          onPress={probe(`row:${id}`)}
        >
          <LinkedItemOpenControl
            testID={id}
            url={url}
            isExternalHttpUrl={isExternalHttpUrl}
            openExternalUrl={(target) => probe(`web:${id}:${target}`)()}
            openAppLinkWithConfirmation={(target) => probe(`app:${id}:${target}`)()}
          />
        </View>
      ))}
    </View>
  );
}

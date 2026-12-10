import { View } from "nsh";

import { DeclinePageButton } from "../../src/ui/decline-page-button";
import { declinePageButtonStates } from "../../src/ui/decline-page-button.states";
import { probe } from "../probe";

export function DeclinePageButtonFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {declinePageButtonStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <DeclinePageButton testID={id} {...props} onDecline={probe(`${id}:onDecline`)} />
        </View>
      ))}
    </View>
  );
}

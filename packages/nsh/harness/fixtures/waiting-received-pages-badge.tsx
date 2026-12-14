import { View } from "nsh";

import { WaitingReceivedPagesBadge } from "../../src/ui/waiting-received-pages-badge";
import { waitingReceivedPagesBadgeStates } from "../../src/ui/waiting-received-pages-badge.states";

export function WaitingReceivedPagesBadgeFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {waitingReceivedPagesBadgeStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <WaitingReceivedPagesBadge testID={id} {...props} />
        </View>
      ))}
    </View>
  );
}

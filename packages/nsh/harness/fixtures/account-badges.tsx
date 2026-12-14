import { View } from "nsh";

import { OpenChamberBadge } from "../../src/ui/account-badges";
import { accountBadgesStates } from "../../src/ui/account-badges.states";

export function OpenChamberBadgeFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {accountBadgesStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <OpenChamberBadge testID={id} {...props} />
        </View>
      ))}
    </View>
  );
}

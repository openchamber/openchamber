import { View } from "nsh";

import { MobileHeader } from "../../src/ui/mobile-header";
import { mobileHeaderStates } from "../../src/ui/mobile-header.states";
import { probe } from "../probe";

export function MobileHeaderFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {mobileHeaderStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <View testID={id} class="flex-row items-center">
            <MobileHeader {...props} onOpenSessions={probe(`${id}:onOpenSessions`)} onOpenWorkspace={probe(`${id}:onOpenWorkspace`)} />
          </View>
        </View>
      ))}
    </View>
  );
}

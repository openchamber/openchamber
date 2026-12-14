import { View } from "nsh";

import { SessionsTabTitle } from "../../src/ui/sessions-tab-title";
import { sessionsTabTitleStates } from "../../src/ui/sessions-tab-title.states";

export function SessionsTabTitleFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {sessionsTabTitleStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <SessionsTabTitle testID={id} {...props} />
        </View>
      ))}
    </View>
  );
}

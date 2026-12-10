import { Text, View } from "nsh";

import { SessionMenuItemHint } from "../../src/ui/session-menu-item-hint";
import { sessionMenuItemHintStates } from "../../src/ui/session-menu-item-hint.states";

export function SessionMenuItemHintFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {sessionMenuItemHintStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <SessionMenuItemHint testID={id} {...props} children={<Text>{props.children}</Text>} />
        </View>
      ))}
    </View>
  );
}

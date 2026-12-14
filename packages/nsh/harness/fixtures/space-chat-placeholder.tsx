import { View } from "nsh";

import { SpaceChatPlaceholder } from "../../src/ui/space-chat-placeholder";
import { spaceChatPlaceholderStates } from "../../src/ui/space-chat-placeholder.states";
import { probe } from "../probe";

export function SpaceChatPlaceholderFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {spaceChatPlaceholderStates.map((state) => (
        <View testID={`${state.id}-frame`} class="flex-col" style={{ width: state.width, height: state.height, direction: state.direction }}>
          <SpaceChatPlaceholder
            testID={state.id}
            directory={`/spaces/${state.spaceId}`}
            spaceId={state.spaceId}
            entry={state.entry ?? undefined}
            action={state.action}
            spaceMenuActions={state.menu}
            runSpaceAction={async (spaceId, action) => probe(`${spaceId}:${action}`)()}
          />
        </View>
      ))}
    </View>
  );
}

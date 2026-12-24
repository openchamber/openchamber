import { View } from "nsh";

import type { SpaceEntry } from "@/lib/spaces/spaces-api";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import type { SpaceActionState } from "@/lib/spaces/spaces-store";

import { SpaceChatPlaceholder } from "../../src/ui/space-chat-placeholder";
import { spaceChatPlaceholderStates } from "../../src/ui/space-chat-placeholder.states";
import { probe } from "../probe";

export function SpaceChatPlaceholderFixture() {
  const journey = new Map<string, SpaceEntry>();
  const actions = new Map<string, SpaceActionState>();
  for (const state of spaceChatPlaceholderStates) {
    if (state.entry) journey.set(state.spaceId, state.entry);
    if (state.action) actions.set(state.spaceId, state.action);
  }
  useSpacesStore.setState({ journey, actions });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {spaceChatPlaceholderStates.map((state) => (
        <View testID={`${state.id}-frame`} class="flex-col" style={{ width: state.width, height: state.height, direction: state.direction }}>
          <SpaceChatPlaceholder
            testID={state.id}
            directory={`/spaces/${state.spaceId}`}
            runSpaceAction={async (spaceId, action) => probe(`${spaceId}:${action}`)()}
          />
        </View>
      ))}
    </View>
  );
}

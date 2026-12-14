import { View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import UserTextPart from "../../src/ui/parts-user-text-part";
import { userTextPartOf, userTextPartStates } from "../../src/ui/parts-user-text-part.states";
import { probe } from "../probe";

export function PartsUserTextPartFixture() {
  useUIStore.setState({ userMessageRenderingMode: "plain", collapsibleUserMessages: true });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {userTextPartStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <View testID={state.id} class="flex-col">
            <UserTextPart
              testID={`${state.id}-part`}
              part={userTextPartOf(state.id, state.text)}
              isMobile={false}
              agentMention={state.agentMention}
              messageExpanded={state.expanded}
              onExpandMessage={probe(`expand:${state.id}`)}
              partIndex={0}
              onTruncationChange={(index, truncated) => probe(`truncated:${state.id}:${index}:${truncated ? "yes" : "no"}`)()}
              onCollapsedLinesChange={() => undefined}
              attachmentFilenames={[]}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

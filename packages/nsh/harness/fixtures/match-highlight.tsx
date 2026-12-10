import { Text, View } from "nsh";

import { MatchHighlight } from "../../src/ui/match-highlight/match-highlight";
import { matchHighlightStates, matchSegments } from "../../src/ui/match-highlight/match-highlight.states";

export function MatchHighlightFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 p-4 bg-background text-foreground antialiased">
      {matchHighlightStates.map((state) => (
        <Text
          testID={state.id}
          class={state.typography === "label" ? "text-[13.5px] leading-[20px] text-foreground" : "text-[12.5px] leading-[18px] text-muted-foreground"}
        >
          <MatchHighlight segments={matchSegments(state.text, state.ranges)} />
        </Text>
      ))}
    </View>
  );
}

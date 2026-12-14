import { host, platform, View } from "nsh";

import { AIHighlightsBox } from "../../src/ui/ai-highlights-box";
import { aiHighlightsBoxStates } from "../../src/ui/ai-highlights-box.states";
import { probe } from "../probe";

export function AIHighlightsBoxFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 pt-12 pe-20 text-foreground">
      {aiHighlightsBoxStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <AIHighlightsBox
            testID={id}
            {...props}
            onInsert={(highlights) => {
              probe(`${id}:onInsert`)();
              if (highlights === props.highlights) probe(`${id}:originalHighlights`)();
            }}
          />
        </View>
      ))}
    </View>
  );
}

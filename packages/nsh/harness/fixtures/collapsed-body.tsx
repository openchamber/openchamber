import { host, platform, Text, View } from "nsh";

import { CollapsedBody } from "../../src/ui/collapsed-body";
import { collapsedBodyStates } from "../../src/ui/collapsed-body.states";
import { probe } from "../probe";

export function CollapsedBodyFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-4 bg-background p-4 text-foreground">
      {collapsedBodyStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <CollapsedBody testID={state.id} collapsed={state.collapsed}>
            <View class="gap-3">
              {state.paragraphs.map((paragraph) => (
                <Text class="text-[13.5px] leading-[20px]">{paragraph}</Text>
              ))}
            </View>
          </CollapsedBody>
        </View>
      ))}
    </View>
  );
}

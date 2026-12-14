import { host, View } from "nsh";

import { ModelPickerSectionRail } from "../../src/ui/model-picker-section-rail";
import { modelPickerSectionRailStates } from "../../src/ui/model-picker-section-rail.states";
import { probe } from "../probe";
import { ModelPickerListFixture } from "./model-picker-list";

export function ModelPickerSectionRailFixture() {
  if (host.params.integration === "model-picker-list") return <ModelPickerListFixture />;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {modelPickerSectionRailStates.map(({ id, width, height, direction, reorder, props }) => (
        <View testID={`${id}-frame`} class="flex-row" style={{ width, height, direction }}>
          <ModelPickerSectionRail
            {...props}
            testID={id}
            onJump={(sectionKey) => probe(`${id}:jump:${sectionKey}`)()}
            onReorderProvider={reorder ? (from, to) => probe(`${id}:reorder:${from}:${to}`)() : undefined}
          />
        </View>
      ))}
    </View>
  );
}

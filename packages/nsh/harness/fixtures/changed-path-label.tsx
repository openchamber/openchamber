import { View, host, platform } from "nsh";

import { ChangedPathLabel } from "../../src/ui/changed-path-label";
import { changedPathLabelStates } from "../../src/ui/changed-path-label.states";
import { probe } from "../probe";

export function ChangedPathLabelFixture() {
  if (host.params.reportPlatform === "true") probe(platform.os)();

  return (
    <View testID="fixture" class="items-start gap-3 p-4 text-base leading-6">
      {changedPathLabelStates.map(({ id, props, width, direction }) => (
        <View testID={`${id}-frame`} style={{ width: width ?? 480, direction }}>
          <ChangedPathLabel {...props} testID={id} />
        </View>
      ))}
    </View>
  );
}

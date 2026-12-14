import { View } from "nsh";

import { ArtifactMetaBar } from "../../src/ui/artifact-meta-bar";
import { artifactMetaBarStates } from "../../src/ui/artifact-meta-bar.states";

export function ArtifactMetaBarFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {artifactMetaBarStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <ArtifactMetaBar testID={id} {...props} />
        </View>
      ))}
    </View>
  );
}

import { View } from "nsh";

import { UnreviewedFilesToggle } from "../../src/ui/unreviewed-files-toggle";
import { unreviewedFilesToggleStates } from "../../src/ui/unreviewed-files-toggle.states";
import { probe } from "../probe";

export function UnreviewedFilesToggleFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {unreviewedFilesToggleStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <UnreviewedFilesToggle testID={id} {...props} onChange={probe(`${id}:onChange`)} />
        </View>
      ))}
    </View>
  );
}

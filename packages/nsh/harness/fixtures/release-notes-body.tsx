import { View } from "nsh";

import { ReleaseNotesBody } from "../../src/ui/release-notes-body";
import { releaseNotesBodyStates } from "../../src/ui/release-notes-body.states";

export function ReleaseNotesBodyFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {releaseNotesBodyStates.map(({ id, width, direction, folded, notes }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <ReleaseNotesBody testID={id} notes={notes} folded={folded} />
        </View>
      ))}
    </View>
  );
}

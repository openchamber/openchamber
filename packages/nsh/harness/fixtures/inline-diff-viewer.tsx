import { View } from "nsh";

import { InlineDiffViewer } from "../../src/ui/inline-diff-viewer";
import { inlineDiffViewerStates } from "../../src/ui/inline-diff-viewer.states";

export function InlineDiffViewerFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {inlineDiffViewerStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <InlineDiffViewer testID={id} {...props} wrapLines={false} hideWhitespace={false} />
        </View>
      ))}
    </View>
  );
}

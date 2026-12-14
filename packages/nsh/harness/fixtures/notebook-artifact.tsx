import { View } from "nsh";

import { NotebookArtifact } from "../../src/ui/notebook-artifact";
import { notebookArtifactStates } from "../../src/ui/notebook-artifact.states";

export function NotebookArtifactFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {notebookArtifactStates.map(({ id, width, height, direction, content, sizeBytes }) => (
        <View testID={`${id}-frame`} style={{ width, height, direction }}>
          <NotebookArtifact testID={id} content={content} sizeBytes={sizeBytes} />
        </View>
      ))}
    </View>
  );
}

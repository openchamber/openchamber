import { View } from "nsh";

import { DiffPreview } from "../../src/ui/tool-row-diff-preview";
import { diffPreviewColumns } from "../../src/ui/tool-row-diff-preview.states";

export function ToolRowDiffPreviewFixture() {
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-4 bg-background p-4 text-foreground">
      {diffPreviewColumns.map((column) => (
        <View class="items-start gap-3">
          {column.map(({ id, width, direction, props }) => (
            <View testID={id} style={{ width, direction }}>
              <DiffPreview {...props} testID={`${id}-raw`} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

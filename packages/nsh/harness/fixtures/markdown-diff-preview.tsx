import { View } from "nsh";

import MarkdownDiffPreview from "../../src/ui/markdown-diff-preview";
import { markdownDiffPreviewColumns } from "../../src/ui/markdown-diff-preview.states";

export function MarkdownDiffPreviewFixture() {
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground">
      {markdownDiffPreviewColumns.map((column) => (
        <View class="items-start gap-3">
          {column.map(({ id, width, direction, props }) => (
            <View testID={id} style={{ width, direction }}>
              <MarkdownDiffPreview testID={id} {...props} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

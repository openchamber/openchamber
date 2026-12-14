import { View, host, signal } from "nsh";

import ToolPartDiffPreview from "../../src/ui/tool-part-diff-preview";
import { toolPartDiffPreviewStates } from "../../src/ui/tool-part-diff-preview.states";

export function ToolPartDiffPreviewFixture() {
  const replacement = signal(false);
  if (host.params.case === "recovery") {
    host.on("tool-part-diff-preview:replace", () => replacement.set(true));
    const [valid] = toolPartDiffPreviewStates[0];
    const [invalid] = toolPartDiffPreviewStates[2];
    const props = () => replacement() ? valid.props : { ...invalid.props, patchDiff: valid.props.patchDiff };
    return (
      <View testID="fixture" class="w-[352px] bg-background text-foreground antialiased">
        <ToolPartDiffPreview
          testID="tool-part-diff-preview-recovery"
          diff={props().diff}
          diffViewMode={props().diffViewMode}
          patchDiff={props().patchDiff}
          editorCodeMetrics={{ fontSize: 16, lineHeight: 27 }}
        />
      </View>
    );
  }

  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {toolPartDiffPreviewStates.map((column) => (
        <View class="items-start gap-3">
          {column.map(({ id, width, direction, props }) => (
            <View testID={`${id}-frame`} style={{ width, direction }}>
              <ToolPartDiffPreview testID={id} {...props} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

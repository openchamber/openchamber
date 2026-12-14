import { host, Text, View } from "nsh";

import { renderFileContent } from "../../src/ui/render-file-content";
import { contentSlots, graphicXml, renderFileContentState, stateInputs } from "../../src/ui/render-file-content.states";
import { probe } from "../probe";

export function RenderFileContentFixture() {
  const state = renderFileContentState(String(host.params.state ?? ""));
  const slot = (name: keyof typeof contentSlots) => <Text testID={`${state.id}-${name}`}>{contentSlots[name]}</Text>;
  return (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground" style={{ direction: state.direction }}>
      <View testID={state.id} class="h-[440px]" style={{ width: state.width }}>
        {renderFileContent({
          ...stateInputs(state),
          testID: state.id,
          artifacts: {
            artifactPreview: state.artifact ? slot("artifact") : null,
            fileLoadingState: slot("loading"),
            renderFileErrorState: (file) => <Text testID={`${state.id}-failure`}>{`${file.name}: ${state.error}`}</Text>,
          },
          diagram: { drawioRemountNonce: 0 },
          fileCanvas: { canvasElement: slot("canvas") },
          filePreviewModes: { diagramEditorXml: graphicXml, getMdViewMode: () => state.edit ? "edit" : "preview", handleDiagramChange: (xml) => probe(`diagram:${xml}`)() },
          filePreviewRendering: {
            showCanvas: state.canvas,
            renderShikiFileView: (file, draft) => <Text testID={`${state.id}-shiki`}>{`${file.path} — ${draft}`}</Text>,
          },
          htmlContent: () => slot("html"),
          markdownContent: () => slot("markdown"),
          sourceEditor: () => slot("source"),
        })}
      </View>
    </View>
  );
}

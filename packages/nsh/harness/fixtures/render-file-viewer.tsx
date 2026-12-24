import { Text, View } from "nsh";

import { renderFileViewer } from "../../src/ui/render-file-viewer";
import { renderFileViewerStates, renderFileViewerText, type RenderFileViewerFixtureState } from "../../src/ui/render-file-viewer.states";

const TEXT = "text-[13px] leading-[18px] text-foreground";

function Viewer(props: { state: RenderFileViewerFixtureState }) {
  const state = props.state;
  return renderFileViewer({
    commentPanel: state.commentPanel ? (
      <View testID={`${state.id}-comment-panel`} class="shrink-0 border-b border-edge-muted px-3 py-2">
        <View class="pt-1 pb-0.5">
          <Text class={TEXT}>{renderFileViewerText.commentPanel}</Text>
        </View>
      </View>
    ) : null,
    content: (
      <View testID={`${state.id}-file`} class="h-full w-full p-3">
        <Text class={TEXT}>{renderFileViewerText.content}</Text>
      </View>
    ),
    discardDialog: null,
    extensionNotice: state.extensionNotice ? (
      <View testID={`${state.id}-notice`} class="shrink-0 px-3 py-2">
        <View class="pt-1 pb-0.5">
          <Text class={TEXT}>{renderFileViewerText.extensionNotice}</Text>
        </View>
      </View>
    ) : null,
    hasFile: state.hasFile,
    isLargeFile: state.isLargeFile === true,
    previewScroller: () => undefined,
    toolbar: <Text class={TEXT}>{renderFileViewerText.toolbar}</Text>,
    testID: state.id,
  });
}

export function RenderFileViewerFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-4 bg-background p-4 text-foreground">
      {renderFileViewerStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }}>
          <Viewer state={state} />
        </View>
      ))}
    </View>
  );
}

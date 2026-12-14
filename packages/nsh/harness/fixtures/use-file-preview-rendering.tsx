import { Text, View } from "nsh";

import { useFilePreviewRendering } from "../../src/ui/use-file-preview-rendering";
import type { UseFilePreviewRenderingArgs } from "../../src/ui/use-file-preview-rendering";
import { previewResultText, useFilePreviewRenderingStates } from "../../src/ui/use-file-preview-rendering.states";
import type { UseFilePreviewRenderingState } from "../../src/ui/use-file-preview-rendering.states";
import { probe } from "../probe";

const argsOf = (state: UseFilePreviewRenderingState): UseFilePreviewRenderingArgs => ({
  draft: { draftContent: state.content },
  editor: { wrapLines: state.wrapLines },
  fileComments: {
    cancel: probe(`${state.id}:cancel`),
    commentText: "",
    deleteDraft: probe(`${state.id}:deleteDraft`),
    editingDraftId: null,
    filesLineDrafts: [],
    handleSaveComment: () => {
      probe(`${state.id}:handleSaveComment`)();
      return true;
    },
    isDragging: false,
    lineSelection: state.lineSelection ?? null,
    markdownPreviewRef: { current: null },
    setCommentText: probe(`${state.id}:setCommentText`),
    setLineSelection: probe(`${state.id}:setLineSelection`),
    startEdit: probe(`${state.id}:startEdit`),
  },
  fileDocument: {
    fileError: state.fileError ?? null,
    fileLoading: state.fileLoading ?? false,
    filePositionKey: state.file.path,
    loadedFilePath: state.loadedFilePath ?? state.file.path,
  },
  fileEditorExtensions: { editorCode: null },
  fileKinds: {
    canMountCanvas: state.canMountCanvas ?? false,
    canUseShikiFileView: true,
    hasCanvas: state.hasCanvas ?? false,
    isJson: state.isJson ?? false,
    isMarkdown: state.isMarkdown ?? false,
  },
  filePreviewModes: { getMdViewMode: () => state.mdViewMode ?? "edit" },
  markdownPreview: { mdPreviewContainerRef: { current: null } },
  scope: { panelRoot: "/workspace/openchamber", root: "/workspace/openchamber" },
  tabs: { selectedFile: { name: state.file.name, path: state.file.path, type: "file" }, selectedFilePath: state.file.path },
  themes: { currentTheme: { metadata: { variant: state.variant ?? "light" } } },
  viewModes: {
    canvasViewMode: state.canvasViewMode ?? "preview",
    jsonViewMode: state.jsonViewMode ?? "text",
    mdViewMode: state.mdViewMode ?? "edit",
    textViewMode: state.textViewMode ?? "view",
  },
  filePreviewScrollPosition: (positionKey) => {
    probe(`${state.id}:scrollKey:${positionKey ?? "none"}`)();
    return { setScroller: probe(`${state.id}:setScroller:${positionKey ?? "none"}`), restore: probe(`${state.id}:restore:${positionKey ?? "none"}`) };
  },
});

function PreviewFrame(props: { state: UseFilePreviewRenderingState }) {
  const { id, width, height, direction, file, content } = props.state;
  const rendering = useFilePreviewRendering(argsOf(props.state));
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <Text testID={`${id}-result`} class="text-[12px] leading-[16px] text-muted-foreground">
        {previewResultText({
          showCanvas: rendering.showCanvas(),
          isLargeFile: rendering.isLargeFile(),
          assetsColorScheme: rendering.markdownDocumentAssets()?.colorScheme ?? null,
          widgetCount: rendering.blockWidgets().length,
        })}
      </Text>
      <View testID={id} class="w-full" style={{ height }}>
        {rendering.renderShikiFileView({ name: file.name, path: file.path, type: "file" }, content)}
      </View>
    </View>
  );
}

export function UseFilePreviewRenderingFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {useFilePreviewRenderingStates.map((state) => (
        <PreviewFrame state={state} />
      ))}
    </View>
  );
}

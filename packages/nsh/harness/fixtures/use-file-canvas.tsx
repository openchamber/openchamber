import { View } from "nsh";

import { t } from "../../src/lib/i18n";
import { useFileCanvas, useFileCanvasState, type UseFileCanvasInput } from "../../src/ui/use-file-canvas";
import { FILE_CANVAS_CONTENT, FILE_CANVAS_EDITOR, FILE_CANVAS_PATH, useFileCanvasStates, type UseFileCanvasState } from "../../src/ui/use-file-canvas.states";
import { probe } from "../probe";

function CanvasState(props: { state: UseFileCanvasState }) {
  const state = props.state;
  const canvasState = useFileCanvasState();
  const fake: UseFileCanvasInput = {
    canvasState,
    draft: { draftContent: FILE_CANVAS_CONTENT },
    fileAssets: { loadCanvasBytes: async () => new Uint8Array(new ArrayBuffer(0)) },
    fileDocument: { editorDocumentPath: FILE_CANVAS_PATH, loadedFilePath: FILE_CANVAS_PATH },
    fileKinds: { binaryCanvas: state.binary, displaySelectedPath: FILE_CANVAS_PATH, guestFileEditor: FILE_CANVAS_EDITOR, hasUnknownEncoding: false },
    filePreviewModes: { handleCanvasUnsupported: probe(`${state.id}:unsupported`) },
    filePreviewRendering: { showCanvas: state.showCanvas },
    fileSaving: { saveNow: probe(`${state.id}:save`) },
    tabs: { selectedFile: { name: "architecture.excalidraw", path: FILE_CANVAS_PATH, type: "file" }, selectedFileIsOutsideWorkspace: false, selectedFilePathRef: { current: FILE_CANVAS_PATH } },
    viewModes: { canvasViewModeByPathRef: { current: {} }, setCanvasViewMode: (mode) => probe(`${state.id}:mode:${String(mode)}`)() },
    files: { writeFile: async (path) => ({ success: true, path }), uploadFile: async (path) => ({ success: true, path }) },
    t,
    testID: state.id,
  };
  const { canvasElement } = useFileCanvas(fake);
  return <>{canvasElement}</>;
}

export function UseFileCanvasFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {useFileCanvasStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }}>
          <CanvasState state={state} />
        </View>
      ))}
    </View>
  );
}

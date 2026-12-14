import { useFileCanvas, useFileCanvasState } from "@/components/views/files/view/useFileCanvas";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { FILE_CANVAS_CONTENT, FILE_CANVAS_EDITOR, FILE_CANVAS_PATH, useFileCanvasStates, type UseFileCanvasState } from "../../../src/ui/use-file-canvas.states";
import { Tag } from "./tag";

type Input = Parameters<typeof useFileCanvas>[0];

function CanvasState({ state }: { state: UseFileCanvasState }) {
  const { t } = useI18n();
  const canvasState = useFileCanvasState();
  const fake = {
    canvasState,
    draft: { draftContent: FILE_CANVAS_CONTENT },
    fileAssets: { loadCanvasBytes: async () => new Uint8Array(new ArrayBuffer(0)) },
    fileDocument: { editorDocumentPath: FILE_CANVAS_PATH, loadedFilePath: FILE_CANVAS_PATH },
    fileKinds: { binaryCanvas: state.binary, displaySelectedPath: FILE_CANVAS_PATH, guestFileEditor: FILE_CANVAS_EDITOR, hasUnknownEncoding: false },
    filePreviewModes: { handleCanvasUnsupported: () => undefined },
    filePreviewRendering: { showCanvas: state.showCanvas },
    fileSaving: { saveNow: () => undefined },
    tabs: { selectedFile: { name: "architecture.excalidraw", path: FILE_CANVAS_PATH, type: "file" }, selectedFileIsOutsideWorkspace: false, selectedFilePathRef: { current: FILE_CANVAS_PATH } },
    viewModes: { canvasViewModeByPathRef: { current: {} }, setCanvasViewMode: () => undefined },
    files: { writeFile: async () => ({ success: true }), uploadFile: async () => ({ success: true }) },
    t,
  };
  // SAFETY: the fixture gives each hook result only the fields useFileCanvas reads, as packages/ui's hooks return them.
  const { canvasElement } = useFileCanvas(fake as Input);
  return canvasElement;
}

export function UseFileCanvasFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {useFileCanvasStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: state.height }}>
              <Tag id={state.id}>
                <CanvasState state={state} />
              </Tag>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}

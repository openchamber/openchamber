import type { useFileTabs } from "@/components/views/files/view/useFileTabs";

import type { useFileCanvasState } from "../../../../../ui/use-file-canvas";
import type { useFileDiagram, useFilePreviewModes } from "./useFilePreviewModes";
import type { useFileSaving } from "./useFileSaving";

const SAVED_MARK_MS = 1500;

export function useFileSaveButtons({ canvasState, diagram, filePreviewModes, fileSaving, tabs }: {
  canvasState: Pick<ReturnType<typeof useFileCanvasState>, "setCanvasSaved">;
  diagram: Pick<ReturnType<typeof useFileDiagram>, "diagramAutoSaveTimerRef" | "diagramEditorRef" | "setDiagramSaved">;
  filePreviewModes: Pick<ReturnType<typeof useFilePreviewModes>, "saveDiagramXml">;
  fileSaving: Pick<ReturnType<typeof useFileSaving>, "saveDraft">;
  tabs: Pick<ReturnType<typeof useFileTabs>, "selectedFile">;
}) {
  const saveCanvas = async () => {
    if (!await fileSaving.saveDraft()) return;
    canvasState.setCanvasSaved(true);
    setTimeout(() => canvasState.setCanvasSaved(false), SAVED_MARK_MS);
  };

  const saveDiagram = async () => {
    const { diagramAutoSaveTimerRef, diagramEditorRef, setDiagramSaved } = diagram;
    const xml = diagramEditorRef.current?.getXml();
    if (diagramAutoSaveTimerRef.current) {
      clearTimeout(diagramAutoSaveTimerRef.current);
      diagramAutoSaveTimerRef.current = null;
    }
    const path = tabs.selectedFile?.path;
    if (!path || !xml || !await filePreviewModes.saveDiagramXml(path, xml)) return;
    setDiagramSaved(true);
    setTimeout(() => setDiagramSaved(false), SAVED_MARK_MS);
  };

  return { saveCanvas, saveDiagram };
}

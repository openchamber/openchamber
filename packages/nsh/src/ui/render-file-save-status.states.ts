import type { FileSaveStatusOptions } from "./render-file-save-status";

type Inputs = Pick<FileSaveStatusOptions, "canvasState" | "diagram" | "draft" | "fileKinds" | "viewModes" | "saveShortcut">;
export type FileSaveStatusState = Inputs & { id: string; dirty: boolean; width: number; direction: "ltr" | "rtl"; branch: "canvas" | "diagram" | "text" | "saving" | "saved" | "empty" };
const base: FileSaveStatusState = {
  id: "save-auto-dirty", branch: "text", width: 280, direction: "ltr", dirty: true, saveShortcut: "⌘S",
  canvasState: { canvasSaved: false }, diagram: { diagramSaved: false },
  draft: { autoSaveEnabled: true, autoSaveStatus: "idle", isSaving: false },
  fileKinds: { canEdit: true, hasCanvas: false, isDrawio: false, isTextFile: true },
  viewModes: { canvasViewMode: "preview", drawioViewMode: "preview" },
};
const canvas: FileSaveStatusState = { ...base, id: "save-canvas", branch: "canvas", fileKinds: { ...base.fileKinds, hasCanvas: true } };
const diagram: FileSaveStatusState = { ...base, id: "save-diagram", branch: "diagram", fileKinds: { ...base.fileKinds, isDrawio: true } };
const saved: FileSaveStatusState = { ...base, id: "save-saved", branch: "saved", dirty: false, draft: { ...base.draft, autoSaveStatus: "saved" } };
export const fileSaveStates: readonly FileSaveStatusState[] = [
  base,
  { ...base, id: "save-manual-dirty", draft: { ...base.draft, autoSaveEnabled: false } },
  canvas,
  { ...canvas, id: "save-canvas-done", canvasState: { canvasSaved: true } },
  { ...canvas, id: "save-canvas-source", branch: "text", viewModes: { ...base.viewModes, canvasViewMode: "edit" } },
  diagram,
  { ...diagram, id: "save-diagram-done", diagram: { diagramSaved: true } },
  { ...diagram, id: "save-diagram-source", branch: "text", viewModes: { ...base.viewModes, drawioViewMode: "edit" } },
  { ...base, id: "save-saving", branch: "saving", draft: { ...base.draft, isSaving: true } },
  saved,
  { ...saved, id: "save-saved-dirty", branch: "text", dirty: true },
  { ...saved, id: "save-idle", branch: "empty", draft: { ...base.draft, autoSaveStatus: "idle" } },
  { ...base, id: "save-read-only", branch: "empty", fileKinds: { ...base.fileKinds, canEdit: false } },
  { ...base, id: "save-non-text", branch: "empty", fileKinds: { ...base.fileKinds, isTextFile: false } },
  { ...base, id: "save-narrow", width: 72 },
  { ...saved, id: "save-rtl", direction: "rtl" },
];

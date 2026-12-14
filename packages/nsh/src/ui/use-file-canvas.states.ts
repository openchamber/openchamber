export type UseFileCanvasState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  showCanvas: boolean;
  binary: boolean;
};

export const FILE_CANVAS_PATH = "/home/dev/openchamber/docs/architecture.excalidraw";
export const FILE_CANVAS_EDITOR = {
  guestId: "excalidraw",
  editor: { id: "excalidraw", title: "Excalidraw", match: ["*.excalidraw"], entry: "editor.html", content: "text" as const },
};
export const FILE_CANVAS_CONTENT = "{\"type\":\"excalidraw\",\"elements\":[]}";

export const useFileCanvasStates: readonly UseFileCanvasState[] = [
  { id: "use-file-canvas-shown", width: 560, height: 420, direction: "ltr", showCanvas: true, binary: false },
  { id: "use-file-canvas-hidden", width: 560, height: 420, direction: "ltr", showCanvas: false, binary: false },
  { id: "use-file-canvas-rtl", width: 560, height: 420, direction: "rtl", showCanvas: true, binary: false },
];

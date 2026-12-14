export type RenderFileViewerFixtureState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  hasFile: boolean;
  isLargeFile?: boolean;
  commentPanel?: boolean;
  extensionNotice?: boolean;
};

/** The text of the placeholder parts both fixtures hand the viewer. */
export const renderFileViewerText = {
  toolbar: "src/app/total.ts",
  content: "File content",
  commentPanel: "Whole file comment",
  extensionNotice: "Open with an extension",
};

export const renderFileViewerStates: readonly RenderFileViewerFixtureState[] = [
  { id: "render-file-viewer", width: 560, height: 200, direction: "ltr", hasFile: true },
  { id: "render-file-viewer-empty", width: 560, height: 200, direction: "ltr", hasFile: false },
  { id: "render-file-viewer-panels", width: 560, height: 240, direction: "ltr", hasFile: true, commentPanel: true, extensionNotice: true },
  { id: "render-file-viewer-large", width: 560, height: 200, direction: "ltr", hasFile: true, isLargeFile: true },
  { id: "render-file-viewer-narrow", width: 320, height: 200, direction: "ltr", hasFile: true, commentPanel: true },
  { id: "render-file-viewer-rtl", width: 560, height: 240, direction: "rtl", hasFile: true, commentPanel: true, extensionNotice: true },
];

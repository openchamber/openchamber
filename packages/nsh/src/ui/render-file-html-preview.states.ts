export type RenderFileHtmlPreviewState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  preview:
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; kind: "document"; html: string; pageKey: string };
};

export const RENDER_FILE_HTML_PREVIEW_PATH = "/repo/site/index.html";

export const renderFileHtmlPreviewStates: readonly RenderFileHtmlPreviewState[] = [
  { id: "render-file-html-preview-loading", width: 480, height: 240, direction: "ltr", preview: { status: "loading" } },
  { id: "render-file-html-preview-error", width: 480, height: 240, direction: "ltr", preview: { status: "error", message: "The preview could not load site/index.html: the file is outside the workspace and the server refused to read it." } },
  { id: "render-file-html-preview-document", width: 480, height: 240, direction: "ltr", preview: { status: "ready", kind: "document", html: "<!doctype html><html><body><h1>Site</h1></body></html>", pageKey: "local:/repo/site/index.html#1" } },
  { id: "render-file-html-preview-narrow", width: 200, height: 240, direction: "ltr", preview: { status: "error", message: "Not found." } },
  { id: "render-file-html-preview-rtl", width: 480, height: 240, direction: "rtl", preview: { status: "loading" } },
];

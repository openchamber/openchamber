import type { FileNode } from "@/components/views/files/view/fileViewTypes";

type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  file: FileNode | null;
  loading: boolean;
  pdfAuth: boolean;
  error: string | null;
  canvas: boolean;
  artifact: boolean;
  edit: boolean;
  content: string;
};

export const fileContentDraft = "Draft: Привіт, OpenChamber";
export const graphicXml = '<mxfile><diagram name="Page-1" id="one"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>';
export const contentSlots = { loading: "Loading the file", canvas: "File canvas", artifact: "Document preview", markdown: "Markdown preview", html: "HTML preview", source: "Source editor" };
const file = (name: string): FileNode => ({ path: `/workspace/${name}`, name, type: "file", extension: name.split(".").at(-1) });
const state = (id: string, patch: Partial<State> = {}): State => ({ id: `render-file-content-${id}`, width: 450, direction: "ltr", file: file("example.ts"), loading: false, pdfAuth: false, error: null, canvas: false, artifact: false, edit: false, content: "", ...patch });
export const renderFileContentStates = [
  state("empty", { file: null, loading: true, error: "Ignored without a file" }),
  state("loading", { loading: true, error: "Ignored while loading", canvas: true }),
  state("pdf-auth", { file: file("guide.pdf"), pdfAuth: true, artifact: true }),
  state("error", { error: "Permission denied", artifact: true, canvas: true }),
  state("canvas", { canvas: true, artifact: true, file: file("diagram.drawio") }),
  state("artifact", { artifact: true, file: file("diagram.drawio") }),
  state("diagram", { file: file("diagram.drawio") }),
  state("diagram-source", { file: file("diagram.drawio"), edit: true }),
  state("json", { file: file("data.jsonc"), content: '{"open": {"nested": {"answer": 42}}, /* note */ "visible": true,}' }),
  state("json-invalid", { file: file("data.json"), content: "{" }),
  state("json-empty", { file: file("data.json") }),
  state("json-source", { file: file("data.json"), edit: true }),
  state("markdown", { file: file("README.md") }),
  state("markdown-source", { file: file("README.md"), edit: true }),
  state("html", { file: file("index.html") }),
  state("html-source", { file: file("index.html"), edit: true }),
  state("read-only"),
  state("source", { edit: true }),
  state("narrow", { width: 200, file: file("README.md") }),
  state("rtl", { direction: "rtl", file: null }),
];

export type RenderFileContentState = (typeof renderFileContentStates)[number];
export const renderFileContentState = (id: string) => renderFileContentStates.find((item) => item.id === id) ?? renderFileContentStates[0];

export function stateInputs(state: State) {
  const extension = state.file?.extension;
  const preview = state.edit ? "edit" : "preview";
  return {
    draft: { draftContent: fileContentDraft },
    fileAssets: { isPdfAssetAuthLoading: state.pdfAuth },
    fileDocument: { editorDocumentPath: state.file?.path ?? null, fileContent: state.content, fileError: state.error, fileLoading: state.loading },
    fileKinds: { isDrawio: extension === "drawio", isHtml: extension === "html", isJson: extension === "json" || extension === "jsonc", isMarkdown: extension === "md", canUseShikiFileView: extension === "ts" },
    tabs: { selectedFile: state.file },
    viewModes: { drawioViewMode: preview, htmlViewMode: preview, jsonViewMode: state.edit ? "text" : "tree", textViewMode: state.edit ? "edit" : "view" },
  } as const;
}

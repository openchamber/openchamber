import type { FileNode } from "@/components/views/files/view/fileViewTypes";

export type FileToolbarState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  kind: "text" | "html" | "markdown" | "canvas" | "diagram" | "binary";
  file: FileNode | null;
  path: string;
  copyPath: boolean;
  editable: boolean;
  preview: boolean;
  mobile?: boolean;
  vscode?: boolean;
  local?: boolean;
  allowAnnotation?: boolean;
  annotating?: boolean;
  commentOpen?: boolean;
  goToLine?: boolean;
  dirty?: boolean;
  saving?: boolean;
  autosave?: boolean;
  saved?: boolean;
  download?: boolean;
  wrap?: boolean;
};

function state(name: string, options: Partial<FileToolbarState> = {}): FileToolbarState {
  const kind = options.kind ?? "text";
  const extension = { text: "ts", html: "html", markdown: "md", canvas: "canvas", diagram: "drawio", binary: "png" }[kind];
  const fileName = `Readme.${extension}`;
  const file: FileNode = { name: fileName, path: `/workspace/docs/${fileName}`, extension, type: "file" };
  return {
    id: `use-file-toolbar-${name}`, width: 550, direction: "ltr", kind, file,
    path: `docs/${fileName}`, editable: kind !== "binary", preview: false, copyPath: true, ...options,
  };
}

export const fileToolbarStates = [
  state("unselected", { file: null }),
  state("source"),
  state("read-only", { editable: false, copyPath: false }),
  state("empty-path", { path: "" }),
  state("remote-download", { kind: "binary", download: true }),
  state("local", { local: true }),
  state("comment-open", { commentOpen: true }),
  state("html-annotate-available", { kind: "html", preview: true, allowAnnotation: true }),
  state("html-annotating", { kind: "html", preview: true, allowAnnotation: true, annotating: true }),
  state("html-annotate-load", { kind: "html" }),
  state("html-mobile", { kind: "html", mobile: true }),
  state("html-vscode", { kind: "html", vscode: true }),
  state("markdown", { kind: "markdown", preview: true }),
  state("go-to-line", { goToLine: true }),
  state("programmatic-save", { saving: true, dirty: true }),
  state("saved", { saved: true, autosave: true }),
  state("dirty-manual", { dirty: true }),
  state("dirty-autosave", { dirty: true, autosave: true }),
  state("canvas-save", { kind: "canvas", preview: true }),
  state("diagram-save", { kind: "diagram", preview: true, saved: true }),
  state("binary-no-saving", { kind: "binary", dirty: true, saving: true }),
  state("narrow", { kind: "markdown", width: 160, path: "Матеріали/Дуже довга назва документа.md", dirty: true }),
  state("rtl", { kind: "html", direction: "rtl", path: "المشروع/ملاحظات الإصدار.html" }),
];

export function fileToolbarCases(selected?: string) {
  return fileToolbarStates.filter(({ id, local }) => selected ? id === selected : !local);
}

export function fileToolbarColumns(states: readonly FileToolbarState[]) {
  const split = Math.ceil(states.length / 2);
  return [states.slice(0, split), states.slice(split)];
}

export const fileToolbarText = "Text from the selected file";

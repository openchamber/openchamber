import type { BookSheet, WorkbookDocument } from "@/components/views/files/previews/workbook/model";

export type OfficeArtifactState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  name: string;
  path: string;
  sizeBytes: number | null;
  branch: "loading" | "read-failed" | "retry" | "unreadable" | "parse-error" | "page" | "book" | "book-layout-loading" | "book-layout-error";
  slides?: number | null;
  multiple?: boolean;
  canSave?: boolean;
  protected?: boolean;
};

const state = (name: string, branch: OfficeArtifactState["branch"], options: Partial<OfficeArtifactState> = {}): OfficeArtifactState => {
  const filename = options.name ?? (branch.startsWith("book") ? "book.xlsx" : `${name}.pptx`);
  return {
    id: `office-artifact-${name}`,
    width: 420,
    height: 210,
    direction: "ltr",
    name: filename,
    path: `/workspace/${filename}`,
    sizeBytes: 2048,
    branch,
    ...options,
  };
};

export const officeArtifactStates: readonly OfficeArtifactState[] = [
  state("loading", "loading"),
  state("read-failed", "read-failed", { name: "A presentation with a very long name that cannot be read.pptx", width: 230 }),
  state("retry", "retry", { name: "doc.docx" }),
  state("unreadable", "unreadable", { name: "old.doc" }),
  state("parse-error", "parse-error", { name: "locked.docx" }),
  state("deck", "page", { slides: 3 }),
  state("one-slide", "page", { slides: 1 }),
  state("document-rtl", "page", { slides: null, sizeBytes: null, direction: "rtl", name: "المستند.docx", width: 230 }),
  state("workbook", "book", { sizeBytes: null, multiple: true, height: 280 }),
  state("editable", "book", { canSave: true, height: 280 }),
  state("protected", "book", { canSave: true, protected: true, height: 280 }),
  state("sheet-loading", "book-layout-loading"),
  state("sheet-error", "book-layout-error"),
];

export const freshBytes = () => new Uint8Array([1, 2, 3]);
export const pageHtml = "<p>Office document preview</p>";

export function workbookDocument(state: OfficeArtifactState): WorkbookDocument {
  const data: BookSheet = {
    name: "Data",
    rowCount: 3,
    columnCount: 2,
    protected: state.protected === true,
    locked: new Set(),
    cells: new Map([
      ["1:0", { row: 1, column: 0, kind: "number", raw: "1", display: "1" }],
      ["3:1", { row: 3, column: 1, kind: "text", raw: "b", display: "b" }],
    ]),
  };
  return {
    sheets: state.multiple ? [data, { ...data, name: "Summary" }] : [data],
    definedNames: [],
    date1904: false,
    write: async () => freshBytes(),
    canRestructure: () => false,
    restructure: async () => freshBytes(),
  };
}

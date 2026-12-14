type Cell = readonly [row: number, column: number, value: string];
export type WorkbookSheetFixture = { name: string; cells: readonly Cell[] };

type Preview =
  | { kind: "loading"; original: string }
  | { kind: "failed" | "empty-workbook" }
  | { kind: "document"; original: string; modified: string }
  | { kind: "workbook"; before: readonly WorkbookSheetFixture[]; after: readonly WorkbookSheetFixture[] };

export type OfficeDocumentDiffState = {
  id: string;
  width: number;
  height?: number;
  direction: "ltr" | "rtl";
  preview: Preview;
};

const original = "data:application/zip;base64,UEsDBBQAAAAIAAAAIQD7FR6cPAAAAFkAAAARAAAAd29yZC9kb2N1bWVudC54bWyzKbdKyU8uzU3NK7GzKbdKyk+pBNEFIKIIRJTYBZYmFpWkFuVUKhTkJObZ6IPEQGQRmCwAkxB9+kiGAQBQSwECFAMUAAAACAAAACEA+xUenDwAAABZAAAAEQAAAAAAAAAAAAAAgAEAAAAAd29yZC9kb2N1bWVudC54bWxQSwUGAAAAAAEAAQA/AAAAawAAAAAA";
const modified = "data:application/zip;base64,UEsDBBQAAAAIAAAAIQDEr9XVRAAAAGEAAAARAAAAd29yZC9kb2N1bWVudC54bWyzKbdKyU8uzU3NK7GzKbdKyk+pBNEFIKIIRJTYBaWWZRanpigUliYWlaQW5VQqFOQk5tnog+RAZBGYLACTEP36SIYCAFBLAQIUAxQAAAAIAAAAIQDEr9XVRAAAAGEAAAARAAAAAAAAAAAAAACAAQAAAAB3b3JkL2RvY3VtZW50LnhtbFBLBQYAAAAAAQABAD8AAABzAAAAAAA=";

export const officeDocumentDiffFixtureLocale = "es";
export const loadingDocumentName = "still-comparing.docx";

function state(
  name: string,
  preview: Preview,
  frame: Partial<Pick<OfficeDocumentDiffState, "direction" | "width" | "height">> = {},
): OfficeDocumentDiffState {
  return { id: `office-document-diff-${name}`, width: 376, direction: "ltr", preview, ...frame };
}

const changed: Preview = {
  kind: "workbook",
  before: [{ name: "Budget", cells: [[1, 0, "Fixed"], [2, 0, "10"], [3, 0, "70"]] }],
  after: [{ name: "Budget", cells: [[1, 0, "Fixed"], [2, 0, "12"], [4, 1, "80"]] }],
};
const bookWithSheet: Preview = {
  kind: "workbook",
  before: [
    { name: "Budget", cells: [[1, 0, "10"]] },
    { name: "Archived", cells: [[1, 0, "60"]] },
  ],
  after: [
    { name: "Budget", cells: [[1, 0, "12"]] },
    { name: "Previsión", cells: [[1, 0, "90"]] },
    { name: "Vacía", cells: [] },
  ],
};

export const officeDocumentDiffTruncatedState = state("truncated", {
  kind: "workbook",
  before: [{ name: "Budget", cells: [] }],
  after: [{
    name: "Budget",
    cells: Array.from({ length: 2001 }, (_, index): Cell => [index + 1, 0, "12"]),
  }],
}, { height: 156 });

export const officeDocumentDiffStates: readonly OfficeDocumentDiffState[] = [
  state("loading", { kind: "loading", original }, { height: 120 }),
  state("failed", { kind: "failed" }, { height: 120 }),
  state("empty-workbook", { kind: "empty-workbook" }, { height: 96 }),
  state("same-text", { kind: "document", original, modified: original }, { height: 96 }),
  state("text", { kind: "document", original, modified }),
  state("added-text", { kind: "document", original: "", modified }),
  state("removed-text", { kind: "document", original, modified: "" }),
  state("changed", changed),
  state("sheets", bookWithSheet),
  state("narrow", changed, { width: 156 }),
  state("rtl", {
    kind: "workbook",
    before: [{ name: "Previsión", cells: [[1, 0, "Administración presupuestaria definitivamente provisional"]] }],
    after: [{ name: "Previsión", cells: [[1, 0, "Administración presupuestaria efectivamente consolidada"]] }],
  }, { direction: "rtl" }),
  officeDocumentDiffTruncatedState,
];

export const officeDocumentDiffTextFrame = "whitespace-pre-wrap text-[13.5px] leading-[20px] text-foreground";

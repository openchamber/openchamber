export type RenderFileSourceEditorFixtureState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  content: string;
  canEdit: boolean;
  masked?: boolean;
  isMobile?: boolean;
  selection?: { start: number; end: number };
};

const SOURCE = [
  "export function total(items: { price: number }[]): number {",
  "  let sum = 0;",
  "  for (const item of items) sum += item.price;",
  "  return sum;",
  "}",
].join("\n");

export const renderFileSourceEditorStates: readonly RenderFileSourceEditorFixtureState[] = [
  { id: "render-file-source-editor", width: 560, height: 160, direction: "ltr", content: SOURCE, canEdit: true },
  { id: "render-file-source-editor-read-only", width: 560, height: 160, direction: "ltr", content: SOURCE, canEdit: false },
  { id: "render-file-source-editor-selection", width: 560, height: 160, direction: "ltr", content: SOURCE, canEdit: true, selection: { start: 4, end: 2 } },
  { id: "render-file-source-editor-masked", width: 560, height: 160, direction: "ltr", content: SOURCE, canEdit: true, masked: true },
  { id: "render-file-source-editor-mobile", width: 360, height: 160, direction: "ltr", content: SOURCE, canEdit: true, isMobile: true },
  { id: "render-file-source-editor-rtl", width: 560, height: 160, direction: "rtl", content: SOURCE, canEdit: true, masked: true },
];

type FilePositionEditorState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  value: string;
  readOnly?: boolean;
  detached?: boolean;
  highlightLines?: { start: number; end: number };
  enableSearch?: boolean;
  searchOpen?: boolean;
};

export const filePositionEditorId = "file-position-editor";
export const baseEditorId = `${filePositionEditorId}-base`;
export const editorFrameHeight = 128;
export const shortSource = "á😀";
export const targetLine = 16;
export const targetAnchor = 7;
export const targetHead = 2;
export const targetScroll = targetLine * 24;

const source = Array.from({ length: 28 }, (_, line) => `Entry ${line + 1}`).join("\n");
const translatedSource = "مرحبًا بكم في محرر الملفات\nاستئناف العمل عند الموضع السابق";
const wideSource = `const message = "${translatedSource.replace("\n", " ")}";`;

export const filePositionEditorStates: readonly FilePositionEditorState[] = [
  { id: baseEditorId, width: 510, direction: "ltr", value: source, enableSearch: true },
  { id: `${filePositionEditorId}-empty`, width: 510, direction: "ltr", value: "" },
  { id: `${filePositionEditorId}-readonly`, width: 510, direction: "ltr", value: "Leave this file as it is.", readOnly: true },
  { id: `${filePositionEditorId}-detached`, width: 510, direction: "ltr", value: "Hidden text", detached: true },
  { id: `${filePositionEditorId}-highlight`, width: 510, direction: "ltr", value: "First line\nHighlighted line\nLast line", highlightLines: { start: 2, end: 2 } },
  { id: `${filePositionEditorId}-search-open`, width: 510, direction: "ltr", value: "Find this word twice: word.", enableSearch: true, searchOpen: true },
  { id: `${filePositionEditorId}-search-readonly`, width: 510, direction: "ltr", value: "Find this without replacing it.", readOnly: true, enableSearch: true, searchOpen: true },
  { id: `${filePositionEditorId}-narrow`, width: 180, direction: "ltr", value: wideSource },
  { id: `${filePositionEditorId}-rtl`, width: 300, direction: "rtl", value: translatedSource },
];

export const filePositionEditorActions = [
  { id: `${filePositionEditorId}-select`, key: "filesView.editor.goToLine" },
  { id: `${filePositionEditorId}-close`, key: "dialog.common.actions.close" },
  { id: `${filePositionEditorId}-open`, key: "openInApp.actions.open" },
  { id: `${filePositionEditorId}-shorten`, key: "settings.providers.page.openCodeGo.replace" },
] as const;

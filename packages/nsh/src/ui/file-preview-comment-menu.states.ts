export const FILE_PREVIEW_PATH = "docs/guide.md";

export const FILE_PREVIEW_CONTENT = [
  "# Guide",
  "",
  "Install the app, then open a project folder.",
  "Sessions run in the folder you pick and keep their history there.",
  "",
  "Comments on a file go to the next message you send.",
].join("\n");

export const FILE_PREVIEW_SELECTED = "Sessions run in the folder you pick and keep their history there.";

export type FilePreviewCommentMenuFixtureState = {
  id: string;
  frame: { width: number; height: number };
  direction: "ltr" | "rtl";
  selected: string | null;
};

export const filePreviewCommentMenuStates: readonly FilePreviewCommentMenuFixtureState[] = [
  { id: "file-preview-comment-menu", frame: { width: 640, height: 360 }, direction: "ltr", selected: FILE_PREVIEW_SELECTED },
  { id: "file-preview-comment-menu-none", frame: { width: 640, height: 360 }, direction: "ltr", selected: null },
  { id: "file-preview-comment-menu-rtl", frame: { width: 640, height: 360 }, direction: "rtl", selected: FILE_PREVIEW_SELECTED },
];

export function filePreviewCommentMenuState(unit: string | undefined) {
  return filePreviewCommentMenuStates.find(({ id }) => id === unit) ?? filePreviewCommentMenuStates[0];
}

import type { FileTreeDropIndicatorProps } from "./file-tree-drop-indicator";

type FileTreeDropIndicatorState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  props: Omit<FileTreeDropIndicatorProps, "testID">;
};

export const fileTreeDropIndicatorFixtureLocale = "uk";

const empty = {
  uploadTarget: null,
  isUploading: false,
  uploadTargetLabel: "",
  moveTarget: null,
  moveTargetLabel: "",
};
const upload = { uploadTarget: "/repo/incoming", uploadTargetLabel: "incoming" };
const move = { moveTarget: "/repo/archive", moveTargetLabel: "archive" };
const longPath = "проєкт/матеріали/документація/приклади/файли-для-завантаження";

function state(
  name: string,
  props: Partial<FileTreeDropIndicatorState["props"]>,
  width = 320,
  direction: FileTreeDropIndicatorState["direction"] = "ltr",
): FileTreeDropIndicatorState {
  return { id: `file-tree-drop-indicator-${name}`, width, height: 48, direction, props: { ...empty, ...props } };
}

export const fileTreeDropIndicatorStates = [
  state("empty", { ...upload, uploadTarget: "", isUploading: true }),
  state("upload", upload),
  state("uploading", { ...upload, isUploading: true }),
  state("move", { ...move, isUploading: true }),
  state("both", { ...upload, ...move, uploadTargetLabel: "inbox" }),
  state("narrow", { uploadTarget: `/repo/${longPath}`, uploadTargetLabel: longPath }, 160),
  state("rtl", { moveTarget: "/repo/ملفات", moveTargetLabel: "ملفات" }, 320, "rtl"),
];
